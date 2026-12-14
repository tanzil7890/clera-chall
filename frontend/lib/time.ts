/**
 * Time formatting that gives the same text on the server and in the browser
 * (fixed locale, fixed zone), so client components do not mismatch on
 * hydration.
 */
const UTC_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

/** "14 Dec, 00:41:28 UTC" */
export function formatUtc(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : `${UTC_TIME.format(date)} UTC`;
}
