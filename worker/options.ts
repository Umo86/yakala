import type { Config } from "./billing";
import { providers } from "./auth";
/** What can change without new code: categories, plans, the boost price and the features that have their keys. */
export async function options(env: Config) {
  const db = env.DB;
  const all = async (sql: string) =>
    (await db.prepare(sql).bind().all<any>()).results;
  return {
    categories: await all(
      "SELECT id,en,tr,food,shown FROM categories ORDER BY position,id",
    ),
    plans: await all(
      "SELECT id,en,tr,pence,months,branches FROM plans WHERE shown=1 ORDER BY pence,id",
    ),
    boost: await db
      .prepare("SELECT boost_pence AS pence,boost_hours AS hours FROM settings")
      .bind()
      .first<{ pence: number; hours: number }>(),
    signin: providers(env),
    writer: !!env.ANTHROPIC_API_KEY,
  };
}
/** Every category, and whether the food rules apply to it. */
export type Kinds = Map<string, boolean>;
export async function kinds(env: Config): Promise<Kinds> {
  const { results } = await env.DB.prepare("SELECT id,food FROM categories")
    .bind()
    .all<any>();
  return new Map(results.map((r) => [r.id, !!r.food]));
}
