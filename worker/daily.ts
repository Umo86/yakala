import type { Config } from "./billing";
import { check } from "./store";
import { inDeal, products, spot } from "../lib/products";
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;

/** Product alerts, flash deals nearby and what customers want most. */
export async function daily(
  env: Config,
  user: { id: string },
  action: string,
  body: any,
) {
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  const uid = user.id;
  switch (action) {
    case "wish":
      check(products.includes(body.product) && typeof body.on === "boolean");
      await q(
        body.on
          ? "INSERT INTO wishes VALUES(?,?) ON CONFLICT DO NOTHING"
          : "DELETE FROM wishes WHERE profile=? AND product=?",
        uid,
        body.product,
      ).run();
      return true;
    case "flash_near": {
      const { on, lat, lng, name } = body;
      check(typeof on === "boolean");
      if (on)
        check(
          Number.isFinite(lat) &&
            Math.abs(lat) <= 90 &&
            Number.isFinite(lng) &&
            Math.abs(lng) <= 180 &&
            typeof name === "string" &&
            name.length <= 60,
        );
      // About 100 metres: enough for "within a mile", less than an exact address.
      const round = (n: number) => Math.round(n * 1000) / 1000;
      await q(
        "UPDATE profiles SET near_lat=?,near_lng=?,near_name=? WHERE id=?",
        on ? round(lat) : null,
        on ? round(lng) : null,
        on ? name : null,
        uid,
      ).run();
      return true;
    }
    case "most_wanted": {
      check(id(body.shop));
      check(
        await q(
          "SELECT 1 FROM memberships WHERE profile=? AND business=?",
          uid,
          body.shop,
        ).first(),
        403,
      );
      // Shops see products and totals only, never anybody's own search words.
      const people: Record<string, Set<string>> = {};
      const add = (product: string, who: string) =>
        (people[product] ||= new Set()).add(who);
      const wishes = await q(
        "SELECT w.profile,w.product FROM wishes w JOIN profiles p ON p.id=w.profile WHERE p.suspended=0 LIMIT ?",
        50000,
      ).all<{ profile: string; product: string }>();
      for (const w of wishes.results) add(w.product, w.profile);
      const searches = await q(
        "SELECT s.profile,s.needle FROM searches s JOIN profiles p ON p.id=s.profile WHERE p.suspended=0 AND s.needle<>'' LIMIT ?",
        50000,
      ).all<{ profile: string; needle: string }>();
      for (const s of searches.results)
        for (const product of spot(s.needle)) add(product, s.profile);
      const now = Date.now();
      const deals = await q(
        "SELECT json_extract(d.details,'$.title') AS title,json_extract(d.details,'$.description') AS description,json_extract(d.details,'$.bag') AS bag FROM deals d JOIN active_shops b ON b.id=d.business WHERE d.ended=0 AND d.ends>? AND d.opens<=? AND (d.stock IS NULL OR d.stock>0)",
        now,
        now,
      ).all<any>();
      const live = new Set(deals.results.flatMap((d) => inDeal(d)));
      return Object.entries(people)
        .map(([product, who]) => ({
          product,
          people: who.size,
          live: live.has(product),
        }))
        .sort((a, b) => b.people - a.people || +a.live - +b.live)
        .slice(0, 8);
    }
  }
}
