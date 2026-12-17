/**
 * Self-hosted Better Auth for THIS app (server-only).
 *
 * The app runs its own Better Auth at `/api/auth/*`, so sessions stay on this
 * app's own origin. Sign-in method:
 *   - Email + password (toggled in `./email-password`). The first account is
 *     created from the setup screen; after that, sign-up is closed (see
 *     `src/routes/api/auth/$.ts` and `./setup.server`).
 *
 * External sign-in providers are not wired right now.
 *
 * Tri-mode:
 *   - Deployed: `DATABASE_URL` + `BETTER_AUTH_URL` are injected, so accounts
 *     are persisted in Postgres.
 *   - Sandbox live preview: embedded PGLite DB (same DB as app data) with a
 *     dynamic baseURL derived per-request from the (proxied) host, validated
 *     against the preview allowlist. Live-preview iframe clients use a bearer
 *     token (partitioned cookies) — see `client.ts`.
 *   - Off (`VITE_AUTH_ENABLED=false`): no sign-in; `requireUserId` resolves a
 *     dev user with no database configured, and throws fail-closed once
 *     `DATABASE_URL` is set (see `verify.server.ts`).
 *
 * NEVER import this from client code — it pulls in `pg` + server-only Better
 * Auth internals. The client uses `@/lib/auth/client`; components read the user
 * via `@/lib/auth/use-current-user`; server functions get a verified id via
 * `@/lib/auth/middleware`.
 */
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { ensureDbReady, getPglite } from "../db";
import { emailAndPasswordEnabled } from "./email-password";
import { pgliteDialect } from "./pglite-dialect";
import { PREVIEW_ALLOWED_HOSTS, PREVIEW_EXTRA_HOSTS } from "./preview";

// Kick (and share) PGLite bootstrap as soon as the auth server module loads.
void ensureDbReady();

/**
 * Preview secret must outlive module reloads: PGLite (and its session rows) is
 * stored on `globalThis`, so an HMR re-eval of this file must NOT mint a new
 * signing secret or every existing session becomes invalid mid-dev. Process
 * restart clears both the secret and PGLite together.
 */
const globalAuthRef = globalThis as typeof globalThis & {
  __lineageAuthPreviewSecret__?: string;
};
function previewAuthSecret(): string {
  globalAuthRef.__lineageAuthPreviewSecret__ ??= randomBytes(32).toString("hex");
  return globalAuthRef.__lineageAuthPreviewSecret__;
}

/** Read an env var, treating empty/whitespace as unset. */
const env = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
};

/** Parse a boolean env switch ("true"/"false", "1"/"0"); undefined when unset. */
function envFlag(key: string): boolean | undefined {
  const value = env(key)?.toLowerCase();
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return undefined;
}

// Explicit off-switch. The deployer sets `VITE_AUTH_ENABLED=true` when it
// provisions auth; set it to "false" to force auth off everywhere (dev user).
const authDisabled = env("VITE_AUTH_ENABLED") === "false";

/** True when real auth is enforced (email/password). */
export const authConfigured = !authDisabled;

// This app's own Better Auth origin. When deployed the deployer injects the
// public URL. In the sandbox live preview there's no fixed URL (each preview
// gets a dynamic host), so we hand Better Auth a dynamic baseURL: it derives
// the origin per-request from the (proxied) host, validated against the preview
// allowlist, which makes the preview origin concrete.
const explicitBaseURL = env("BETTER_AUTH_URL");

// Secure cookies only work over HTTPS (browsers drop them on plain HTTP LAN
// addresses like http://192.168.1.20:3000). Auto rule: HTTPS BETTER_AUTH_URL ->
// Secure cookies with the `__Host-` prefix; HTTP URL -> plain cookies; no
// BETTER_AUTH_URL (preview) -> Secure. `AUTH_COOKIE_SECURE=true|false` overrides.
function baseUrlIsHttps(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}
const secureCookies =
  envFlag("AUTH_COOKIE_SECURE") ?? (explicitBaseURL ? baseUrlIsHttps(explicitBaseURL) : true);
// `__Host-` cookies must be Secure, so plain HTTP uses plain cookie names.
const cookiePrefix = secureCookies ? "__Host-lineage-auth" : "lineage-auth";

// Explicit `string[]` (not a readonly tuple) — Better Auth's DynamicBaseURLConfig
// requires a mutable `allowedHosts: string[]`.
// Preview proxy hosts too (Freebuff preview), so sign-in works there as well.
const previewAllowedHosts: string[] = [
  ...PREVIEW_ALLOWED_HOSTS,
  ...PREVIEW_EXTRA_HOSTS,
];
// Local dev servers (the template's 8080 contract and startup.sh's 3000).
// Browsers may send Origin as any of these for the same server — trusting only
// `localhost` rejects `127.0.0.1` and breaks email/password with "Invalid
// origin".
const LOCAL_DEV_ORIGINS: string[] = ["localhost", "127.0.0.1", "[::1]"].flatMap((host) =>
  ["8080", "3000"].map((port) => `http://${host}:${port}`),
);
const baseURL = explicitBaseURL ?? {
  // Include loopback hosts so dynamic baseURL resolves for local email/password
  // (not only the preview wildcard).
  allowedHosts: [...previewAllowedHosts, "localhost", "127.0.0.1", "[::1]"],
  // `auto` → trust both http:// and https:// expansions of allowedHosts
  // (preview is https; local dev is http).
  protocol: "auto" as const,
  fallback: "http://localhost:8080",
};

// Origins Better Auth accepts on credentialed POSTs (sign-up/sign-in, etc.).
// Missing entries here surface as FORBIDDEN "Invalid origin".
const trustedOrigins: string[] = explicitBaseURL
  ? [explicitBaseURL, ...LOCAL_DEV_ORIGINS]
  : [
      // Host wildcards (matched against Origin's host)
      ...previewAllowedHosts,
      // Full-origin wildcards (matched against Origin)
      ...previewAllowedHosts.flatMap((host) => [`https://${host}`, `http://${host}`]),
      ...LOCAL_DEV_ORIGINS,
    ];

const databaseUrl = env("DATABASE_URL");

// Real Postgres when `DATABASE_URL` is set (deployed apps), else the app's
// embedded PGLite (preview) via a Kysely dialect — so Better Auth persists to the
// SAME DB as app data, including email/password users. Both use the Better Auth
// schema from `migrations/auth/0001_auth.sql`, copied into `migrations/` when
// the app turns sign-in on.
const database = databaseUrl
  ? new Pool({ connectionString: databaseUrl })
  : { dialect: pgliteDialect(() => getPglite()), type: "postgres" as const };

/** Session token cookie name. */
const SESSION_TOKEN_COOKIE = `${cookiePrefix}.session_token`;

export const auth = betterAuth({
  baseURL,
  // Deployed apps inject BETTER_AUTH_SECRET. Preview: process-stable secret on
  // globalThis so HMR doesn't invalidate PGLite-backed sessions (see above).
  secret: env("BETTER_AUTH_SECRET") ?? previewAuthSecret(),
  database,

  // CSRF / origin check for credentialed auth POSTs (email sign-up/sign-in, …).
  // See `trustedOrigins` construction above — must cover live preview hosts AND
  // local loopback variants, or clients get "Invalid origin".
  trustedOrigins,

  // Cache the session in the short-lived signed `session_data` cookie so reads
  // (incl. the client's `/get-session`) skip the DB — this shrinks the "loading"
  // window and reduces auth flicker.
  session: { cookieCache: { enabled: true, maxAge: 300 } },

  // Local email/password — toggled only via `./email-password` (not a plugin).
  // `autoSignIn: false` stops a new account creation from opening a session
  // (admin-created family accounts must not sign the admin out).
  ...(emailAndPasswordEnabled
    ? { emailAndPassword: { enabled: true, autoSignIn: false } }
    : {}),

  // Cookie mode follows `secureCookies` above: Secure + `__Host-` names over
  // HTTPS, plain names without Secure over plain HTTP. Better Auth's auto
  // `__Secure-` prefix permits Domain, so drop it (`useSecureCookies: false`)
  // and set the names and attributes ourselves.
  advanced: {
    useSecureCookies: false,
    defaultCookieAttributes: { secure: secureCookies, sameSite: "lax", path: "/" },
    cookies: {
      session_token: { name: SESSION_TOKEN_COOKIE },
      session_data: { name: `${cookiePrefix}.session_data` },
      account_data: { name: `${cookiePrefix}.account_data` },
      dont_remember: { name: `${cookiePrefix}.dont_remember` },
    },
  },

  plugins: [
    // Accept `Authorization: Bearer <session-token>` as an alternative to the
    // cookie. Needed for the LIVE PREVIEW: the app runs in an embedded iframe
    // where cookies are partitioned, so after sign-in it authenticates with a
    // bearer token instead (see `client.ts`). The hook only fires when an
    // Authorization header is present, so the cookie path (deployed apps) is
    // unaffected.
    bearer(),

    // Bridges Better Auth's Set-Cookie into TanStack Start responses. MUST be
    // last so it runs after every other plugin's hooks.
    tanstackStartCookies(),
  ],
});
