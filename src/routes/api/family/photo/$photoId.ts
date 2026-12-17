import { createFileRoute } from "@tanstack/react-router";
import { requireUserId } from "@/lib/auth/verify.server";
import { MAX_PHOTO_BYTES } from "@/lib/family/limits";

/**
 * Serve one photo of the shared family record.
 *
 * GET /api/family/photo/$photoId[?t=<session bearer token>]
 *
 * The token in the query string is for the live preview only: the app there runs
 * in an iframe with partitioned cookies, so an `<img>` request carries no
 * session cookie. Everywhere else the session cookie identifies the account. Any
 * signed-in account can read the shared photo; signed-out requests get 401.
 */
export const Route = createFileRoute("/api/family/photo/$photoId")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const photoId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
        const token = url.searchParams.get("t") ?? undefined;

        if (!photoId) return new Response("Not found", { status: 404 });

        try {
          await requireUserId(token);
        } catch {
          return new Response("Unauthorized", { status: 401 });
        }

        const { readFamilyPhoto } = await import("@/lib/family/family.server");
        const photo = await readFamilyPhoto(photoId);
        if (!photo) return new Response("Not found", { status: 404 });

        // A fresh Uint8Array copy; the cast satisfies the DOM Blob types.
        const body = photo.data.slice() as unknown as BlobPart;
        return new Response(new Blob([body], { type: photo.contentType }), {
          status: 200,
          headers: {
            "content-type": photo.contentType,
            "content-length": String(photo.data.byteLength),
            "cache-control": "private, max-age=600",
            "x-photo-limit": String(MAX_PHOTO_BYTES),
          },
        });
      },
    },
  },
});
