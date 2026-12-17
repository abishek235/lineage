import { assertAuthConfig } from "../../src/lib/auth/config-check.server";

/**
 * Check Docker / CasaOS sign-in settings before the server starts. A missing
 * secret or a localhost URL stops the container with a clear message instead
 * of letting sign-in fail later in the browser.
 */
export default function authConfigCheckPlugin(): void {
  assertAuthConfig();
}
