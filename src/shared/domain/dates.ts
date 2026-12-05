import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

/**
 * Date rules (see docs/architecture.md):
 * - Expiry and event dates are CALENDAR DATES (no time, no zone), modelled as
 *   `CalendarDate` strings ("YYYY-MM-DD") and stored in Postgres as DATE.
 * - A lot expires at the END of its stated day: it is still valid on the expiry
 *   date and expired from the next day on.
 * - "Today" is the calendar date in the pharmacy timezone, never the server's.
 * - Instants (Date) are shown in the pharmacy timezone; calendar dates are
 *   formatted without any timezone conversion.
 */

export const DEFAULT_TIMEZONE = "America/Argentina/Buenos_Aires";

/** A calendar date as "YYYY-MM-DD". Use the helpers below to create one. */
export type CalendarDate = string;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DISPLAY_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const MONTH_YEAR = /^(\d{1,2})\/(\d{2}|\d{4})$/;
const MS_PER_DAY = 86_400_000;

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function buildCalendarDate(year: number, month: number, day: number): CalendarDate | null {
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

function toParts(date: CalendarDate): { year: number; month: number; day: number } {
  const match = ISO_DATE.exec(date);
  if (!match || !buildCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) {
    throw new RangeError(`Invalid calendar date: ${date}`);
  }
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function toEpochDay(date: CalendarDate): number {
  const { year, month, day } = toParts(date);
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

export function isValidCalendarDate(value: string): value is CalendarDate {
  const match = ISO_DATE.exec(value);
  return !!match && buildCalendarDate(Number(match[1]), Number(match[2]), Number(match[3])) !== null;
}

/** The calendar date of an instant in the given timezone (server TZ is irrelevant). */
export function todayInTz(now: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): CalendarDate {
  const local = new TZDate(now, timeZone);
  return `${pad(local.getFullYear(), 4)}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`;
}

/** Whole days from `today` to `expiryDate`: 0 on the expiry day, negative once expired. */
export function daysUntil(expiryDate: CalendarDate, today: CalendarDate): number {
  return toEpochDay(expiryDate) - toEpochDay(today);
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  const next = new Date((toEpochDay(date) + days) * MS_PER_DAY);
  return `${pad(next.getUTCFullYear(), 4)}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

/** The instant at which a calendar date starts (00:00) in the given timezone. */
export function startOfDayInTz(date: CalendarDate, timeZone: string = DEFAULT_TIMEZONE): Date {
  const { year, month, day } = toParts(date);
  return new Date(new TZDate(year, month - 1, day, 0, 0, 0, 0, timeZone).getTime());
}

/** DD/MM/AAAA, without any timezone conversion. */
export function formatDate(date: CalendarDate): string {
  const { year, month, day } = toParts(date);
  return `${pad(day)}/${pad(month)}/${pad(year, 4)}`;
}

/** DD/MM/AAAA HH:mm for an instant, rendered in the pharmacy timezone. */
export function formatDateTime(instant: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  return format(new TZDate(instant, timeZone), "dd/MM/yyyy HH:mm");
}

/** Strict DD/MM/AAAA parser: returns null for malformed or impossible dates (e.g. 31/02). */
export function parseDisplayDate(input: string): CalendarDate | null {
  const match = DISPLAY_DATE.exec(input.trim());
  if (!match) return null;
  return buildCalendarDate(Number(match[3]), Number(match[2]), Number(match[1]));
}

/** MM/AAAA or MM/AA (20AA) -> last day of that month (stock is valid through that whole day). */
export function expiryFromMonthYear(input: string): CalendarDate | null {
  const match = MONTH_YEAR.exec(input.trim());
  if (!match) return null;
  const month = Number(match[1]);
  const year = match[2]!.length === 2 ? 2000 + Number(match[2]) : Number(match[2]);
  if (month < 1 || month > 12) return null;
  return buildCalendarDate(year, month, daysInMonth(year, month));
}

/** Prisma DATE columns come back as a Date at UTC midnight. */
export function fromDbDate(value: Date): CalendarDate {
  return `${pad(value.getUTCFullYear(), 4)}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
}

/** CalendarDate -> Date at UTC midnight, the shape Prisma expects for DATE columns. */
export function toDbDate(date: CalendarDate): Date {
  const { year, month, day } = toParts(date);
  return new Date(Date.UTC(year, month - 1, day));
}

const TIME_OF_DAY = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** True for a 24h "HH:mm" time (what `<input type="time">` submits). */
export function isValidTime(value: string): boolean {
  return TIME_OF_DAY.test(value);
}

/** The instant at which `time` ("HH:mm") on a calendar date happens in the given timezone. */
export function zonedInstant(date: CalendarDate, time: string, timeZone: string = DEFAULT_TIMEZONE): Date {
  const match = TIME_OF_DAY.exec(time);
  if (!match) throw new RangeError(`Invalid time: ${time}`);
  const { year, month, day } = toParts(date);
  return new Date(new TZDate(year, month - 1, day, Number(match[1]), Number(match[2]), 0, 0, timeZone).getTime());
}

/** HH:mm for an instant, rendered in the pharmacy timezone. */
export function formatTime(instant: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  return format(new TZDate(instant, timeZone), "HH:mm");
}

/** ISO weekday of a calendar date: 1 = Monday ... 7 = Sunday. */
export function isoWeekday(date: CalendarDate): number {
  const { year, month, day } = toParts(date);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** Number of days in a month (`month` is 1..12). */
export function daysInCalendarMonth(year: number, month: number): number {
  return daysInMonth(year, month);
}

/** "2026-11-05" -> { year: 2026, month: 11, day: 5 }. Throws for an invalid date. */
export function splitCalendarDate(date: CalendarDate): { year: number; month: number; day: number } {
  return toParts(date);
}

/**
 * As-you-type mask for expiry dates on a numeric keypad (no "/" key): MM/AA or MM/AAAA, as printed on
 * medicine boxes. Keeps up to 6 digits and inserts the slash ("122026" → "12/2026"). No trailing
 * slash is added, so backspace works naturally.
 */
export function formatExpiryTyping(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 6);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

/** "2026-12-31" -> "12/26", the short form the expiry fields take. */
export function toMonthYear(date: CalendarDate): string {
  const [year, month] = date.split("-");
  return `${month}/${year!.slice(2)}`;
}
