import { useState } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Pane } from "@/components/shell";
import { buttonClass } from "@/components/ui/button";
import { Field, controlClass } from "@/components/ui/field";
import { authClient, rememberSessionToken } from "@/lib/auth/client";
import { getSetupState } from "@/lib/auth/setup.functions";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in · Lineage" }] }),
  loader: async () => {
    const { needsSetup } = await getSetupState();
    if (needsSetup) throw redirect({ to: "/setup" });
  },
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setBusy(true);
    const result = await authClient.signIn.email({ email: email.trim(), password });
    setBusy(false);
    if (result.error) {
      setError(result.error.message || "That email or password was not accepted.");
      return;
    }
    // Preview panels embed the app, so the cookie may not come back on the next
    // request — keep the returned session token as a bearer for that case.
    rememberSessionToken(result.data?.token);
    await navigate({ to: "/" });
  }

  return (
    <Pane className="flex flex-col">
      <div className="m-auto grid w-full max-w-md gap-5">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Welcome to Lineage</h1>
          <p className="mt-2 text-sm text-pretty text-muted">
            Sign in to open the family tree. Each person keeps their own reminder time; an admin
            sets up the shared mailbox.
          </p>
        </div>
        <form
          className="silk-card grid gap-4 rounded-xl border border-line bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field label="Email">
            <input
              className={controlClass}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label="Password">
            <input
              className={controlClass}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          {error ? <p className="text-sm text-accent-strong">{error}</p> : null}
          <button type="submit" className={buttonClass()} disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </Pane>
  );
}
