/**
 * Live-preview host patterns (server-only — NEVER import from the client).
 *
 * Preview proxies serve the app on dynamic hosts that cannot be pre-registered
 * per app, so Better Auth accepts these host wildcards when it derives the
 * preview's real origin from the request. The OAuth `redirect_uri` then becomes
 * the concrete preview URL.
 */
export const PREVIEW_ALLOWED_HOSTS = ["*.grok-sandbox.com"] as const;

/**
 * Extra hosts the sandbox live preview can be served on. The Freebuff preview
 * proxy serves this app on its own host (`*.agent37.app`, and `*.freebuff.site`
 * for older preview links), so Better Auth must accept those origins too —
 * otherwise email sign-up/sign-in fails with FORBIDDEN "Invalid origin".
 *
 * Only used when no `BETTER_AUTH_URL` is injected (preview / local dev); a
 * deployed app trusts its own origin only.
 */
export const PREVIEW_EXTRA_HOSTS = ["*.agent37.app", "*.freebuff.site"] as const;
