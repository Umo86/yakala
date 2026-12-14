import type { Config } from "./billing";
import { check } from "./store";
const DAY = 86400000;
/** Whether this person may add another branch to this shop. */
export async function mayBranch(env: Config, uid: string, main: unknown) {
  check(typeof main === "string" && main.length < 80);
  const row = await env.DB.prepare(
    `SELECT p.branches,(SELECT count(*) FROM applications WHERE branch_of=b.id AND status<>'rejected') AS used
     FROM memberships m JOIN businesses b ON b.id=m.business JOIN plans p ON p.id=b.plan
     WHERE m.profile=? AND m.role='owner' AND b.id=? AND b.parent IS NULL AND b.suspended=0`,
  )
    .bind(uid, main)
    .first<{ branches: number; used: number }>();
  check(row, 403);
  check(row.used < row.branches, 409, "branch_limit");
}
/** The main shop and its branches side by side, for the owner. */
export async function branches(
  env: Config,
  user: { id: string },
  action: string,
  body: any,
) {
  if (action !== "shop_branches") return;
  const { shop } = body,
    now = Date.now();
  check(typeof shop === "string" && shop.length < 80);
  const main = await env.DB.prepare(
    `SELECT p.branches AS allowed FROM memberships m JOIN businesses b ON b.id=m.business JOIN plans p ON p.id=b.plan
     WHERE m.profile=? AND m.role='owner' AND b.id=? AND b.parent IS NULL`,
  )
    .bind(user.id, shop)
    .first<{ allowed: number }>();
  check(main, 403);
  const { results } = await env.DB.prepare(
    `SELECT a.id,json_extract(a.details,'$.name') AS name,json_extract(a.details,'$.address') AS address,json_extract(a.details,'$.postcode') AS postcode,
      a.status,a.reason,a.id=?1 AS main,a.id IN (SELECT id FROM active_shops) AS live,
      (SELECT count(*) FROM deals WHERE business=a.id AND ended=0 AND ends>?2 AND opens<=?2) AS deals,
      (SELECT count(*) FROM reservations WHERE business=a.id AND status='collected' AND settled>?3) AS collected,
      (SELECT coalesce(sum(quantity*price),0) FROM reservations WHERE business=a.id AND status='collected' AND settled>?3) AS revenue
     FROM applications a WHERE a.id=?1 OR a.branch_of=?1 ORDER BY main DESC,a.submitted`,
  )
    .bind(shop, now, now - 30 * DAY)
    .all<any>();
  return {
    allowed: main.allowed,
    used: results.filter((r) => !r.main && r.status !== "rejected").length,
    rows: results,
  };
}
