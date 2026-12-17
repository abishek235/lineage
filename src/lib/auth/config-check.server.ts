/**
 * Startup checks for Docker / CasaOS sign-in settings.
 *
 * The app can run without these in the sandbox preview (it derives a dynamic
 * URL and a temporary secret). In Docker the settings must be explicit, or
 * sign-in breaks later in the browser. Fail at startup with a clear message
 * instead.
 */

const PLACEHOLDER_SECRET = "replace-with-a-long-random-string";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);
const URL_EXAMPLE = "http://192.168.1.20:3000 or https://tree.example.com";

function authConfigProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];

  const secret = env.BETTER_AUTH_SECRET?.trim() ?? "";
  if (!secret) {
    problems.push("BETTER_AUTH_SECRET is missing. Set it to a random string of at least 32 characters.");
  } else if (secret === PLACEHOLDER_SECRET) {
    problems.push("BETTER_AUTH_SECRET is still the placeholder. Set it to a random string of at least 32 characters.");
  } else if (secret.length < 32) {
    problems.push("BETTER_AUTH_SECRET is too short. Use at least 32 characters.");
  }

  const rawUrl = env.BETTER_AUTH_URL?.trim() ?? "";
  if (!rawUrl) {
    problems.push(`BETTER_AUTH_URL is missing. Set it to the address you open in the browser, for example ${URL_EXAMPLE}.`);
  } else {
    let url: URL | null = null;
    try {
      url = new URL(rawUrl);
    } catch {
      url = null;
    }
    if (!url) {
      problems.push(`BETTER_AUTH_URL is not a valid address. Use the full address, for example ${URL_EXAMPLE}.`);
    } else if (url.protocol !== "http:" && url.protocol !== "https:") {
      problems.push("BETTER_AUTH_URL must start with http:// or https://.");
    } else if (LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
      problems.push(`BETTER_AUTH_URL points to this computer only. Set it to the address you open in the browser, for example ${URL_EXAMPLE}.`);
    }
  }

  return problems;
}

/**
 * Stop the server when Docker / CasaOS sign-in settings are missing or wrong.
 * Skipped outside Docker (no PGLITE_DATA_DIR), on Vercel, and when auth is off.
 */
export function assertAuthConfig(env: NodeJS.ProcessEnv = process.env): void {
  if (!env.PGLITE_DATA_DIR?.trim()) return;
  if (env.VERCEL) return;
  if (env.VITE_AUTH_ENABLED === "false") return;

  const problems = authConfigProblems(env);
  if (problems.length === 0) return;

  throw new Error(
    [
      "Lineage cannot start because the sign-in settings are not ready.",
      ...problems.map((problem) => `- ${problem}`),
      "Update these values in your CasaOS compose file, then restart the container.",
    ].join("\n"),
  );
}
