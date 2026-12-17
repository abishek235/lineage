import { readFamilyRecord } from "@/lib/family/family.server";
import { dueReminders, isSendTime, isValidEmail, minutesOf, reminderText, zonedNow } from "@/lib/family/mail";
import { deliver, markReminderSent, readAllPrefs, readSmtp, smtpProblem } from "@/lib/family/mail.server";

/**
 * Server-side reminder sender.
 *
 * Runs inside the Node server process (Docker / local dev), so reminders go out
 * at each person's chosen time even when nobody has the app open. The browser
 * only has the manual test and "send what's due" buttons.
 */

const globalRef = globalThis as typeof globalThis & {
  __lineageReminderTimer__?: ReturnType<typeof setInterval>;
  __lineageReminderRunning__?: boolean;
};

const INITIAL_DELAY_MS = 3_000;
const CHECK_INTERVAL_MS = 60_000;

function unref(timer: unknown): void {
  if (typeof timer === "object" && timer && "unref" in timer) {
    (timer as { unref: () => void }).unref();
  }
}

/** Check every enabled reminder once and send the ones that are due. */
async function runDueReminders(now = new Date()): Promise<void> {
  if (globalRef.__lineageReminderRunning__) return;
  globalRef.__lineageReminderRunning__ = true;
  try {
    const smtp = await readSmtp();
    if (!smtp || smtpProblem(smtp)) return;

    const prefs = await readAllPrefs();
    const active = prefs.filter(
      (pref) => pref.enabled === true && isValidEmail(pref.email.trim()),
    );
    if (active.length === 0) return;

    const found = await readFamilyRecord();
    if (!found) return;

    for (const pref of active) {
      const zone = zonedNow(pref.timezone || "Asia/Kolkata", now);
      if (!zone) continue;
      if (!isSendTime(pref.send_time) || zone.minutes < minutesOf(pref.send_time)) continue;
      if (pref.last_sent_on === zone.date) continue;

      const lead = Number(pref.lead_days);
      const leadDays = Number.isInteger(lead) && lead >= 0 && lead <= 60 ? lead : 7;
      const items = dueReminders({
        people: found.record.people,
        unions: found.record.unions,
        events: found.record.events,
        honorees: found.record.honorees,
        leadDays,
        today: zone.date,
      });
      if (items.length === 0) continue;

      const message = reminderText(items);
      const result = await deliver(smtp, pref.email.trim(), message.subject, message.text);
      if (!result.ok) {
        console.error(`[reminders] could not send to ${pref.email}: ${result.error}`);
        continue;
      }
      await markReminderSent(pref.user_id, zone.date);
      console.log(`[reminders] sent ${items.length} reminder(s) to ${pref.email}`);
    }
  } catch (error) {
    console.error("[reminders] check failed:", error);
  } finally {
    globalRef.__lineageReminderRunning__ = false;
  }
}

/**
 * Start the background checker once per server process. Skipped on Vercel
 * (serverless functions do not keep a timer alive) and when explicitly turned
 * off with REMINDER_SCHEDULER=false.
 */
export function startReminderScheduler(): void {
  if (typeof window !== "undefined") return;
  if (process.env.VERCEL) return;
  if (process.env.REMINDER_SCHEDULER === "false" || process.env.REMINDER_SCHEDULER === "0") return;
  if (globalRef.__lineageReminderTimer__) return;

  const tick = () => {
    void runDueReminders();
  };
  const initial = setTimeout(tick, INITIAL_DELAY_MS);
  unref(initial);

  const timer = setInterval(tick, CHECK_INTERVAL_MS);
  unref(timer);
  globalRef.__lineageReminderTimer__ = timer;
}
