import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import type { FamilyAccount } from "./admin.server";

export type { FamilyAccount };

type AccountsResult = { ok: true; accounts: FamilyAccount[] } | { ok: false; error: string };

function errorText(error: unknown): string {
  if (typeof error === "object" && error) {
    const body = (error as { body?: { message?: unknown } }).body;
    if (body && typeof body.message === "string" && body.message) return body.message;
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return "Could not create the account. Try again.";
}

/** Admin-only: list every login account. */
export const listFamilyAccounts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AccountsResult> => {
    const { ensureAdmin, listAccounts } = await import("./admin.server");
    if (!(await ensureAdmin(context.userId))) {
      return { ok: false, error: "Only an admin can manage accounts." };
    }
    return { ok: true, accounts: await listAccounts() };
  });

/** Admin-only: create a login account for a family member. */
export const createFamilyAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { name: string; email: string; password: string }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { ensureAdmin } = await import("./admin.server");
    if (!(await ensureAdmin(context.userId))) {
      return { ok: false, error: "Only an admin can create accounts." };
    }
    const name = typeof data?.name === "string" ? data.name.trim().slice(0, 100) : "";
    const email = typeof data?.email === "string" ? data.email.trim().toLowerCase().slice(0, 200) : "";
    const password = typeof data?.password === "string" ? data.password : "";
    if (name.length < 2) return { ok: false, error: "Enter the person's name." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: "Enter a valid email." };
    }
    if (password.length < 8) {
      return { ok: false, error: "Use at least 8 characters for the password." };
    }
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const existing = await sql<{ id: string }>`
      select id from "user" where lower(email) = ${email} limit 1
    `;
    if (existing.length > 0) {
      return { ok: false, error: "An account with this email already exists." };
    }
    try {
      const { auth } = await import("@/lib/auth/server");
      // autoSignIn is off, so this creates the user and password only; the
      // admin's own session stays untouched.
      await auth.api.signUpEmail({ body: { name, email, password } });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  });
