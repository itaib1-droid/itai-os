// Small date helpers shared by the forms.
//
// A <input type="datetime-local"> gives a wall-clock string with no time zone
// ("2026-12-24T15:00"). Parsing that on the server reads it in the server's
// zone (UTC on Vercel), which shifted every new event and due date by the
// browser's UTC offset. So forms convert it to an ISO instant in the browser,
// where the user's zone is known, before sending it.

const pad = (n: number) => String(n).padStart(2, "0");

export function toDatetimeLocalValue(date: Date | null | undefined): string {
  if (!date) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Rewrites the named datetime-local fields of a form submission as ISO instants. */
export function localFieldsToIso(formData: FormData, names: string[]) {
  for (const name of names) {
    const raw = formData.get(name);
    if (typeof raw !== "string" || !raw) continue;
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) formData.set(name, d.toISOString());
  }
  return formData;
}

/** The next whole hour from now, e.g. 14:20 → 15:00. */
export function nextWholeHour(from = new Date()): Date {
  const d = new Date(from);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

/** A day at 23:59, offset by a number of days from today. */
export function endOfDay(daysFromToday: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(23, 59, 0, 0);
  return d;
}
