/** Extras a shop can switch on. Everything is off until the owner chooses it. */
export const features = [
  "templates",
  "schedule",
  "bags",
  "drops",
  "flash",
  "stamps",
];
/** A flash deal lasts three hours at most. */
export const FLASH = 3 * 3600000;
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
