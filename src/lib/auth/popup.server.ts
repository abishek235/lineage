/**
 * Live-preview sign-in popup endpoint — server-only (NEVER import from client).
 *
 * External sign-in providers are removed for now, so this preview popup no
 * longer starts an OAuth flow. The Vite `authPopupPlugin` still serves
 * `/auth/popup`; it now answers that no external sign-in is enabled.
 */
export async function handleAuthPopupRequest(_request: Request): Promise<Response> {
  return new Response("External sign-in is disabled.", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
