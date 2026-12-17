import { startReminderScheduler } from "../../src/lib/family/reminder-scheduler.server";

/**
 * Start the server-side reminder checker when the Nitro server boots. This is
 * what makes reminders work in Docker while nobody has the app open.
 */
export default function reminderSchedulerPlugin(): void {
  startReminderScheduler();
}
