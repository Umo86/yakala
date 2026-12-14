/** Extras a shop can switch on. Everything is off until the owner chooses it. */
export const features = [
  "templates",
  "schedule",
  "bags",
  "drops",
  "flash",
  "stamps",
  "boosts",
];
/** A flash deal lasts three hours at most. */
export const FLASH = 3 * 3600000;
/** How long a used offer can be shown to staff. */
export const SHOWING = 15 * 60000;
/** Days are 1 for Monday to 7 for Sunday. Times are London times like "12:00". */
export type Repeat = { days?: number[] | null; from?: string; to?: string };
/** Whether an offer that repeats is on right now. Offers without days always are. */
export function openNow(d: Repeat, now: number) {
  if (!d.days) return true;
  const [day, time] = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .split(" ");
  return (
    d.days.includes(new Date(day + "T12:00Z").getUTCDay() || 7) &&
    time >= d.from! &&
    time < d.to!
  );
}
const HOUR = 3600000,
  STEPS = 4;
export type Drop = { floor: number; hours: number };
/**
 * The price in pence right now. With price drops on, it falls in four equal
 * steps over the last hours and reaches the lowest price for the final step.
 */
export function priceAt(
  d: { price: number; ends: string; drop?: Drop | null },
  now: number,
) {
  if (!d.drop) return d.price;
  const length = d.drop.hours * HOUR,
    from = Date.parse(d.ends) - length;
  if (now < from) return d.price;
  const step = Math.min(STEPS, 1 + Math.floor((now - from) / (length / STEPS)));
  return Math.round(d.price - ((d.price - d.drop.floor) * step) / STEPS);
}
