import { getSql } from "@/lib/db";

/** Server-only mail and reminder database helpers. */

interface SmtpRow {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  from_address: string;
}

interface PrefRow {
  user_id: string;
  enabled: boolean;
  email: string;
  lead_days: number;
  send_time: string;
  timezone: string;
  last_sent_on: string | null;
}

function publicError(error: unknown): string {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
  if (code === "EAUTH" || code === "EAUTHFAIL") return "The mailbox rejected that username or password.";
  if (code === "ENOTFOUND" || code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ESOCKET") {
    return "Could not reach that mail server.";
  }
  return "The message could not be sent.";
}

export async function readSmtp(): Promise<SmtpRow | undefined> {
  const sql = await getSql();
  const rows = await sql<SmtpRow>`select host, port, secure, username, password, from_address from smtp_config where id = 'default'`;
  return rows[0];
}

export function smtpProblem(row: SmtpRow | undefined): string | null {
  if (!row?.host || !row.username || !row.password) return "An admin still needs to set up the mail server.";
  return null;
}

export async function deliver(
  row: SmtpRow,
  to: string,
  subject: string,
  text: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const loaded = (await import("nodemailer")) as {
      createTransport?: (options: object) => { sendMail: (message: object) => Promise<unknown> };
      default?: { createTransport: (options: object) => { sendMail: (message: object) => Promise<unknown> } };
    };
    const createTransport = loaded.createTransport ?? loaded.default?.createTransport;
    if (!createTransport) return { ok: false, error: "The message could not be sent." };
    const transport = createTransport({
      host: row.host,
      port: Number(row.port) || 587,
      secure: row.secure === true,
      auth: { user: row.username, pass: row.password },
      connectionTimeout: 12_000,
      greetingTimeout: 12_000,
      socketTimeout: 12_000,
    });
    await transport.sendMail({
      from: row.from_address || row.username,
      to,
      subject,
      text,
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: publicError(error) };
  }
}

export async function readPrefs(userId: string): Promise<PrefRow> {
  const sql = await getSql();
  const rows = await sql<PrefRow>`
    select user_id, enabled, email, lead_days, send_time, timezone, last_sent_on
    from reminder_pref where user_id = ${userId}
  `;
  if (rows[0]) return rows[0];
  const emailRows = await sql<{ email: string }>`select email from "user" where id = ${userId}`;
  const email = emailRows[0]?.email ?? "";
  await sql`insert into reminder_pref (user_id, email) values (${userId}, ${email}) on conflict (user_id) do nothing`;
  const created = await sql<PrefRow>`
    select user_id, enabled, email, lead_days, send_time, timezone, last_sent_on
    from reminder_pref where user_id = ${userId}
  `;
  return created[0];
}

export async function readAllPrefs(): Promise<PrefRow[]> {
  const sql = await getSql();
  return sql<PrefRow>`
    select user_id, enabled, email, lead_days, send_time, timezone, last_sent_on
    from reminder_pref order by user_id
  `;
}

export async function savePrefs(
  userId: string,
  data: { enabled: boolean; email: string; leadDays: number; sendTime: string; timezone: string },
): Promise<void> {
  const sql = await getSql();
  await sql`
    insert into reminder_pref (user_id, enabled, email, lead_days, send_time, timezone)
    values (${userId}, ${data.enabled}, ${data.email}, ${data.leadDays}, ${data.sendTime}, ${data.timezone})
    on conflict (user_id) do update set
      enabled = excluded.enabled,
      email = excluded.email,
      lead_days = excluded.lead_days,
      send_time = excluded.send_time,
      timezone = excluded.timezone
  `;
}

export async function saveSmtp(data: {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  from: string;
}): Promise<void> {
  const sql = await getSql();
  await sql`
    update smtp_config set
      host = ${data.host},
      port = ${data.port},
      secure = ${data.secure},
      username = ${data.username},
      from_address = ${data.from},
      password = case when ${data.password} <> '' then ${data.password} else password end
    where id = 'default'
  `;
}

export async function markReminderSent(userId: string, date: string): Promise<void> {
  const sql = await getSql();
  await sql`update reminder_pref set last_sent_on = ${date} where user_id = ${userId}`;
}
