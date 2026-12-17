import { createRootRoute, HeadContent, Navigate, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { Mark } from "@/components/monogram";
import { Shell } from "@/components/shell";
import { ThemeSwitch } from "@/components/theme-switch";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useFamilyHydrate } from "@/lib/family/store";
import { useFamilySync } from "@/lib/family/sync";
import { THEME_BOOT } from "@/lib/theme";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Lineage" },
      { name: "description", content: "A family tree, directory, and kinship record." },
      { name: "theme-color", content: "#F7F3EA" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
    ],
  }),
  component: Root,
});

function Root() {
  return (
    <html lang="en" data-theme="sage" data-mode="light" suppressHydrationWarning className="antialiased">
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="overflow-x-hidden bg-canvas font-sans text-ink antialiased">
        <PreviewHostBridge />
        <AuthProvider>
          <AppGate />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}

/**
 * Sign-in is required. Signed-out visitors only see the login screen; the app
 * header, the tree and the family data stay unmounted until a session exists.
 */
function AppGate() {
  const { user, isPending } = useCurrentUserState();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const onAuthScreen = pathname === "/login" || pathname === "/setup";

  if (isPending) return <Splash />;
  if (!user) {
    if (!onAuthScreen) return <Navigate to="/login" replace />;
    return <SignedOutFrame />;
  }
  if (onAuthScreen) return <Navigate to="/" replace />;
  return <SignedInApp />;
}

function SignedInApp() {
  useFamilyHydrate();
  useFamilySync();
  return (
    <Shell>
      <Outlet />
    </Shell>
  );
}

function Splash() {
  return (
    <div className="kolam-ground grid h-dvh place-items-center bg-canvas text-ink">
      <div className="flex flex-col items-center gap-3">
        <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent-strong">
          <Mark className="size-8" />
        </span>
        <p className="font-display text-2xl tracking-tight">Lineage</p>
      </div>
    </div>
  );
}

function SignedOutFrame() {
  return (
    <div className="kolam-ground flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
      <header className="silk-edge z-30 flex h-16 shrink-0 items-center justify-between border-b border-line bg-surface px-3 md:px-5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="grid size-9 place-items-center rounded-lg bg-accent-soft text-accent-strong">
            <Mark className="size-6" />
          </span>
          <span className="min-w-0 leading-none">
            <span className="block truncate font-display text-xl tracking-tight">Lineage</span>
            <span lang="ta" className="block truncate text-xs text-gold">
              வம்சம்
            </span>
          </span>
        </span>
        <ThemeSwitch />
      </header>
      <main className="relative min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}
