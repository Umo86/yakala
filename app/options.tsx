import { useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { categories, foods } from "../lib/business";
import { db } from "./account";

type Category = {
  id: string;
  en: string;
  tr: string;
  food: number;
  shown: number;
};
export type Plan = {
  id: string;
  en: string;
  tr: string;
  pence: number;
  months: number;
  branches: number;
};
type Options = {
  categories: Category[];
  plans: Plan[];
  boost: { pence: number; hours: number };
  signin: string[];
  writer: boolean;
};
// What the demo uses, and what the app shows until the server answers.
const first: Options = {
  categories: categories.map((id) => ({
    id,
    en: "",
    tr: "",
    food: +foods.includes(id),
    shown: 1,
  })),
  plans: [
    {
      id: "standard",
      en: "Standard",
      tr: "Standart",
      pence: 2999,
      months: 3,
      branches: 3,
    },
  ],
  boost: { pence: 200, hours: 24 },
  signin: [],
  writer: false,
};
let current = first;
const listeners = new Set<() => void>();
export async function loadOptions() {
  if (!db) return;
  const { data } = await db.rpc("options");
  if (!data?.categories?.length || !data.plans?.length) return;
  current = data;
  listeners.forEach((tell) => tell());
}
/** Categories, plans and prices as the Yakala team set them, in the chosen language. */
export function useOptions() {
  const t = useTranslations(),
    locale = useLocale() === "tr" ? "tr" : "en";
  const o = useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => current,
    () => first,
  );
  const find = (id?: string) => o.categories.find((c) => c.id === id);
  const price = (pence: number) =>
    "£" +
    (pence / 100).toLocaleString(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  return {
    plans: o.plans,
    boost: o.boost,
    /** Other ways to sign in, and whether the writing helper is on. Both need keys. */
    signin: o.signin || [],
    writer: !!o.writer,
    price,
    /** The name of a plan or category in the chosen language. */
    title: (x: { en: string; tr: string }) => x[locale],
    /** The values the price wording needs. Without a plan, the cheapest one. */
    cost: (plan: Plan = o.plans[0]) => ({
      months: plan.months,
      price: price(plan.pence),
    }),
    isFood: (id?: string) => !!find(id)?.food,
    category: (id = "") =>
      find(id)?.[locale] || (categories.includes(id) ? t(id) : t("other")),
    /** The categories to choose from. One that is hidden stays while it is in use. */
    pick: (used?: string) =>
      o.categories.filter((c) => c.shown || c.id === used).map((c) => c.id),
  };
}
