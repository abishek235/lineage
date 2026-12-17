import { todayIso, upcomingItems, type UpcomingItem } from "@/lib/family/occasions";
import type { CulturalEvent, EventHonoree, Person, Union } from "@/lib/family/types";

export function zonedNow(timeZone: string, now = new Date()): { date: string; minutes: number } | null {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(now)
        .map((part) => [part.type, part.value]),
    );
    let hour = Number(parts.hour);
    if (hour === 24) hour = 0;
    const minute = Number(parts.minute);
    if (!parts.year || !parts.month || !parts.day || Number.isNaN(hour) || Number.isNaN(minute)) return null;
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: hour * 60 + minute };
  } catch {
    return null;
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  return zonedNow(timeZone) !== null;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isSendTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function minutesOf(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export const TIME_ZONES = [
  "Asia/Kolkata",
  "Asia/Colombo",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Europe/London",
  "Europe/Paris",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Pacific/Auckland",
  "UTC",
];

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
}

export function dueReminders(input: {
  people: Person[];
  unions: Union[];
  events: CulturalEvent[];
  honorees: EventHonoree[];
  leadDays: number;
  today?: string;
}): UpcomingItem[] {
  const today = input.today ?? todayIso();
  const items = upcomingItems({ ...input, today, withinDays: 366 });
  const events = new Map(input.events.map((event) => [event.id, event]));
  return items.filter((item) => {
    if (item.kind !== "event") return item.days <= input.leadDays;
    const event = item.eventId ? events.get(item.eventId) : undefined;
    if (!event || event.notifyDaysBefore < 0) return false;
    return item.days <= event.notifyDaysBefore;
  });
}

export function reminderText(items: UpcomingItem[]): { subject: string; text: string } {
  const lines = items.map((item) => {
    const when = item.days === 0 ? "Today" : item.days === 1 ? "Tomorrow" : `In ${item.days} days`;
    return `${when} · ${item.date}\n${item.title}\n${item.detail}`;
  });
  const count = items.length;
  return {
    subject: count === 1 ? "Lineage · 1 reminder" : `Lineage · ${count} reminders`,
    text: `Coming up in the family record.\n\n${lines.join("\n\n")}`,
  };
}
