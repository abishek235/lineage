import { createServerFn } from "@tanstack/react-start";

/** True when this installation has no accounts yet. */
export const getSetupState = createServerFn({ method: "GET" }).handler(async () => {
  const { setupNeeded } = await import("./setup.server");
  return { needsSetup: await setupNeeded() };
});
