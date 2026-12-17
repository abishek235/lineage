import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { isSendTime, isValidEmail, isValidTimeZone, zonedNow } from "@/lib/family/mail";

export interface ReminderPrefs {
  enabled: boolean;
  email: string;
  leadDays: number;
  sendTime: string;
  timezone: string;
  lastSentOn: string;
  isAdmin: boolean;
}

export interface SmtpPublic {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  from: string;
  passwordSet: boolean;
}

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function isAdmin(userId: string): Promise<boolean> {
  const { ensureAdmin } = await import("./admin.server");
  return ensureAdmin(userId);
}

export const getMyReminder = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ReminderPrefs> => {
    const admin = await isAdmin(context.userId);
    const { readPrefs } = await import("./mail.server");
    const pref = await readPrefs(context.userId);
    return {
      enabled: pref.enabled === true,
      email: pref.email,
      leadDays: Number(pref.lead_days) || 7,
      sendTime: pref.send_time || "08:00",
      timezone: pref.timezone || "Asia/Kolkata",
      lastSentOn: pref.last_sent_on ?? "",
      isAdmin: admin,
    };
  });

export const saveMyReminder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { enabled: boolean; email: string; leadDays: number; sendTime: string; timezone: string }) => input)
  .handler(async ({ context, data }) => {
    const email = clean(data?.email, 120);
    const sendTime = clean(data?.sendTime, 5);
    const timezone = clean(data?.timezone, 80);
    const leadDays = Number(data?.leadDays);
    if (!isValidEmail(email)) return { ok: false as const, error: "Enter the address that should receive your reminders." };
    if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 60) return { ok: false as const, error: "Look ahead between 0 and 60 days." };
    if (!isSendTime(sendTime)) return { ok: false as const, error: "Choose a time of day." };
    if (!isValidTimeZone(timezone)) return { ok: false as const, error: "That time zone is not recognized." };
    const { savePrefs } = await import("./mail.server");
    await savePrefs(context.userId, { enabled: data.enabled === true, email, leadDays, sendTime, timezone });
    return { ok: true as const };
  });

export const getSmtpSettings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ ok: true; smtp: SmtpPublic } | { ok: false; error: string }> => {
    if (!(await isAdmin(context.userId))) return { ok: false, error: "Only an admin can view the mail server." };
    const { readSmtp } = await import("./mail.server");
    const row = await readSmtp();
    return {
      ok: true,
      smtp: {
        host: row?.host ?? "",
        port: Number(row?.port) || 587,
        secure: row?.secure === true,
        username: row?.username ?? "",
        from: row?.from_address ?? "",
        passwordSet: Boolean(row?.password),
      },
    };
  });

export const saveSmtpSettings = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { host: string; port: number; secure: boolean; username: string; password: string; from: string }) => input)
  .handler(async ({ context, data }) => {
    if (!(await isAdmin(context.userId))) return { ok: false as const, error: "Only an admin can change the mail server." };
    const host = clean(data?.host, 200);
    const username = clean(data?.username, 200);
    const from = clean(data?.from, 200);
    const password = typeof data?.password === "string" ? data.password.slice(0, 200) : "";
    const port = Number(data?.port);
    if (!host) return { ok: false as const, error: "Enter the mail server." };
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false as const, error: "Enter a port from 1 to 65535." };
    if (!username) return { ok: false as const, error: "Enter the mailbox username." };
    const { readSmtp, saveSmtp } = await import("./mail.server");
    const current = await readSmtp();
    if (!password && !current?.password) return { ok: false as const, error: "Enter the mailbox password." };
    await saveSmtp({ host, port, secure: data.secure === true, username, password, from });
    return { ok: true as const };
  });

export const sendFamilyMail = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { kind: "test" | "now"; subject: string; text: string }) => input)
  .handler(async ({ context, data }) => {
    const { readPrefs, readSmtp, smtpProblem, deliver, markReminderSent } = await import("./mail.server");
    const pref = await readPrefs(context.userId);
    const to = pref.email.trim();
    if (!isValidEmail(to)) {
      return { ok: false as const, error: "Save the address that should receive your reminders." };
    }
    const smtp = await readSmtp();
    const problem = smtpProblem(smtp);
    if (problem || !smtp) return { ok: false as const, error: problem ?? "An admin still needs to set up the mail server." };
    const kind = data?.kind === "test" ? "test" : "now";
    const zone = kind === "now" ? zonedNow(pref.timezone || "Asia/Kolkata") : null;
    if (kind === "now" && !zone) return { ok: false as const, error: "That time zone is not recognized." };
    const subject = clean(data?.subject, 140) || (kind === "test" ? "Lineage test" : "Lineage reminder");
    const text = clean(data?.text, 8000) || (kind === "test" ? "This is a test from your family record." : "");
    if (!text) return { ok: false as const, error: "Nothing is due to send." };
    const result = await deliver(smtp, to, subject, text);
    if (!result.ok) return result;
    if (kind === "now" && zone) await markReminderSent(context.userId, zone.date);
    return { ok: true as const };
  });
