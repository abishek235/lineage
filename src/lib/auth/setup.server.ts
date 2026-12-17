import { getSql } from "../db";
import { authConfigured } from "./server";

const globalSetupRef = globalThis as typeof globalThis & {
  __lineageSignUpQueue__?: Promise<unknown>;
};

/** True when auth is on and the database has no accounts yet. */
export async function setupNeeded(): Promise<boolean> {
  if (!authConfigured) return false;
  const sql = await getSql();
  const rows = await sql`select 1 from "user" limit 1`;
  return rows.length === 0;
}

/**
 * Run the sign-up check and the sign-up itself one at a time. Two concurrent
 * first sign-ups would both see an empty "user" table and both succeed; with
 * this lock, the second one waits, then sees the first user and is rejected.
 */
export function withSignUpLock<T>(run: () => Promise<T>): Promise<T> {
  const queue = globalSetupRef.__lineageSignUpQueue__ ?? Promise.resolve();
  const result = queue.then(run, run);
  globalSetupRef.__lineageSignUpQueue__ = result.catch(() => undefined);
  return result;
}
