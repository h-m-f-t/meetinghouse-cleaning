import { SITE } from "../public/checklist.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// The cleaning day that a moment counts toward, such as "2027-01-02". A week runs up
// to and including its cleaning day, and the next begins at midnight where the
// building is. Working in calendar dates keeps this right when the clocks change.
export function cleaningDate(ms, { cleaningDay, timeZone } = SITE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" })
      .formatToParts(ms).map((p) => [p.type, Number(p.value)]),
  );
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const ahead = (DAYS.indexOf(cleaningDay) - date.getUTCDay() + 7) % 7;
  date.setUTCDate(date.getUTCDate() + ahead);
  return date.toISOString().slice(0, 10);
}
