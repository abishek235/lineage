import { getSql } from "../db";

export interface FamilyAccount {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
}

/** Make the first account the admin, then report if this user is one. */
export async function ensureAdmin(userId: string): Promise<boolean> {
  const sql = await getSql();
  await sql`insert into app_admin (user_id) select ${userId} where not exists (select 1 from app_admin)`;
  const rows = await sql<{ user_id: string }>`select user_id from app_admin where user_id = ${userId}`;
  return rows.length > 0;
}

/** All login accounts, with the admin marked. */
export async function listAccounts(): Promise<FamilyAccount[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; name: string; email: string; is_admin: boolean }>`
    select u.id, u.name, u.email, (a.user_id is not null) as is_admin
    from "user" u
    left join app_admin a on a.user_id = u.id
    order by u."createdAt" asc, u.email asc
  `;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    isAdmin: row.is_admin === true,
  }));
}
