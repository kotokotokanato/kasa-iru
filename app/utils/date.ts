interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function partsAt(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0);

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

function addLocalDays(parts: Pick<ZonedParts, "year" | "month" | "day">, days: number) {
  const calendar = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: calendar.getUTCFullYear(),
    month: calendar.getUTCMonth() + 1,
    day: calendar.getUTCDate(),
  };
}

function offsetAt(instantMs: number, timeZone: string): number {
  const zoned = partsAt(new Date(instantMs), timeZone);
  const representedAsUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, zoned.second);
  return representedAsUtc - instantMs;
}

function localDateTimeToInstant(parts: ZonedParts, timeZone: string): Date {
  const wallClockUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const firstPass = wallClockUtc - offsetAt(wallClockUtc, timeZone);
  const secondPass = wallClockUtc - offsetAt(firstPass, timeZone);
  return new Date(secondPass);
}

export function buildReturnTime(now: Date, time: string, timeZone: string): Date {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) throw new Error("帰宅時間の形式が正しくありません");

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error("帰宅時間の形式が正しくありません");

  const localNow = partsAt(now, timeZone);
  const isTomorrow = hour * 60 + minute <= localNow.hour * 60 + localNow.minute;
  const date = addLocalDays(localNow, isTomorrow ? 1 : 0);

  return localDateTimeToInstant({ ...date, hour, minute, second: 0 }, timeZone);
}

export function formatTimeInput(date: Date, timeZone: string): string {
  const parts = partsAt(date, timeZone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

export function defaultReturnTime(now: Date, timeZone: string): string {
  const parts = partsAt(now, timeZone);
  if (parts.hour < 20) return "20:00";
  return formatTimeInput(new Date(now.getTime() + 3 * 60 * 60 * 1000), timeZone);
}

export function formatHour(date: Date, timeZone: string): string {
  return `${partsAt(date, timeZone).hour}時`;
}

export function floorToHour(date: Date): Date {
  const copy = new Date(date);
  copy.setUTCMinutes(0, 0, 0);
  return copy;
}
