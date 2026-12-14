import type { Config } from "./billing";
import { london } from "./store";
const DAY = 86400000;
/** When the week containing this moment began: Monday 00:00 in London. */
export function monday(now: number) {
  const noon = Date.parse(london(new Date(now)).slice(0, 10) + "T12:00:00Z");
  const back = (new Date(noon).getUTCDay() + 6) % 7;
  const day = new Date(noon - back * DAY).toISOString().slice(0, 10);
  const guess = Date.parse(day + "T00:00:00Z");
  // London is either level with UTC or an hour ahead.
  return london(new Date(guess)).startsWith(day + "T00")
    ? guess
    : guess - DAY / 24;
}
/** The numbers the team looks at each week, newest first. */
export async function weeks(env: Config, now: number, count = 8) {
  const starts = [monday(now)];
  while (starts.length < count) starts.push(monday(starts.at(-1)! - DAY));
  const rows = starts.map((from, i) => [from, i ? starts[i - 1] : now + 1]);
  const { results } = await env.DB.prepare(
    `WITH w(a,z) AS (VALUES ${rows.map(() => "(?,?)").join(",")})
     SELECT a AS start,
      (SELECT count(DISTINCT business) FROM deals WHERE created>=a AND created<z) AS shops,
      (SELECT count(*) FROM deals WHERE created>=a AND created<z) AS deals,
      (SELECT count(*) FROM reservations WHERE created>=a AND created<z) AS reservations,
      (SELECT count(*) FROM reservations WHERE created>=a AND created<z AND status='collected') AS collected,
      (SELECT count(*) FROM reservations WHERE created>=a AND created<z AND status IN ('expired','no_show')) AS missed
     FROM w ORDER BY a DESC`,
  )
    .bind(...rows.flat())
    .all<any>();
  return results;
}
