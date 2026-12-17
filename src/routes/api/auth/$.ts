import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { setupNeeded, withSignUpLock } from "@/lib/auth/setup.server";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => auth.handler(request),
      POST: async ({ request }) => {
        const path = new URL(request.url).pathname;
        // Sign-up is open only on first start (no accounts yet). The setup
        // screen creates the admin; after that, no new public accounts.
        if (!/\/sign-up\/email\/?$/.test(path)) return auth.handler(request);
        return withSignUpLock(async () => {
          if (!(await setupNeeded())) {
            return Response.json(
              { message: "Sign-up is closed. Ask an admin for an account." },
              { status: 403 },
            );
          }
          return auth.handler(request);
        });
      },
    },
  },
});
