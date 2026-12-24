export const DEFAULT_APPOINTMENT_TIMEZONE = "America/Argentina/Buenos_Aires";

export function appointmentTimezone(branch?: string | null, organization?: string | null): string {
  return branch || organization || DEFAULT_APPOINTMENT_TIMEZONE;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function timezoneOffsetMs(instant: number, timezone: string): number {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone, calendar: "iso8601", numberingSystem: "latn", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    formatters.set(timezone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(p => [p.type, p.value]));
  const localAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return localAsUtc - Math.floor(instant / 1000) * 1000;
}

// Appointment dates and times are local to the branch. Resolve them to an instant
// before comparing with the clock. A skipped DST time is invalid; for a repeated
// time, use the earlier occurrence because the stored time has no offset.
export function appointmentInstantMs(fecha: string, hora: string, timezone: string): number {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  const time = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/.exec(hora);
  if (!date || !time) return NaN;
  const [, year, month, day] = date.map(Number);
  const hour = Number(time[1]), minute = Number(time[2]), second = Number(time[3] || 0);
  const ms = Number((time[4] || "").padEnd(3, "0").slice(0, 3));
  const wall = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const check = new Date(wall);
  if (year < 100 || check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day || check.getUTCHours() !== hour ||
      check.getUTCMinutes() !== minute || check.getUTCSeconds() !== second) return NaN;

  // Check both sides of a possible daylight-saving transition.
  const offsets = new Set([-36, 0, 36].map(hours => timezoneOffsetMs(wall + hours * 3600000, timezone)));
  const candidates = [...offsets].map(offset => wall - offset)
    .filter(instant => instant + timezoneOffsetMs(instant, timezone) === wall);
  return candidates.length ? Math.min(...candidates) : NaN;
}

export function appointmentMinutesUntil(fecha: string, hora: string, timezone: string, nowMs: number): number {
  return (appointmentInstantMs(fecha, hora, timezone) - nowMs) / 60000;
}
