import { useState } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Pane } from "@/components/shell";
import { buttonClass } from "@/components/ui/button";
import { Field, controlClass } from "@/components/ui/field";
import { authClient, rememberSessionToken } from "@/lib/auth/client";
import { getSetupState } from "@/lib/auth/setup.functions";

export const Route = createFileRoute("/setup")({
  head: () => ({ meta: [{ title: "Create admin · Lineage" }] }),
  loader: async () => {
    const { needsSetup } = await getSetupState();
    if (!needsSetup) throw redirect({ to: "/login" });
  },
  component: SetupPage,
});

function SetupPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError("");
    if (name.trim().length < 2) {
      setError("Enter your name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email.");
      return;
    }
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    const created = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim(),
      password,
    });
    if (created.error) {
      setBusy(false);
      setError(
        created.error.message ||
          "Could not create the admin account. Check the details and try again.",
      );
      return;
    }
    // Sign-up does not open a session; sign in once to start the admin session.
    const result = await authClient.signIn.email({ email: email.trim(), password });
    setBusy(false);
    if (result.error) {
      setError(result.error.message || "The admin account was created. Sign in to continue.");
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
          <h1 className="font-display text-3xl tracking-tight">Create your admin account</h1>
          <p className="mt-2 text-sm text-pretty text-muted">
            Welcome to Lineage. This is the first start, so create the admin account. Use it to
            sign in and to set up the shared mailbox.
          </p>
        </div>
        <form
          className="silk-card grid gap-4 rounded-xl border border-line bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field label="Name">
            <input
              className={controlClass}
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="Email">
            <input
              className={controlClass}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label="Password" hint="At least 8 characters.">
            <input
              className={controlClass}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <Field label="Confirm password">
            <input
              className={controlClass}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </Field>
          {error ? <p className="text-sm text-accent-strong">{error}</p> : null}
          <button type="submit" className={buttonClass()} disabled={busy}>
            {busy ? "Creating…" : "Create admin account"}
          </button>
        </form>
      </div>
    </Pane>
  );
}
