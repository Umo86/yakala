/** The middle of each area below, in the same order. */
export const centres = [
  { lat: 51.577, lng: -0.098 },
  { lat: 51.597, lng: -0.109 },
  { lat: 51.547, lng: -0.075 },
];
export const areas = ["Green Lanes, N4", "Wood Green, N22", "Dalston, E8"];
const shops = [
  "Anadolu Bakery",
  "Gaziantep Sweets",
  "Yeşil Market",
  "Mangal Kitchen",
  "Ada Café",
  "Ege Pide",
];
const miles = [
  [0.2, 0.4, 0.6, 0.8, 1.1, 1.3],
  [1.8, 1.6, 1.4, 1.2, 0.9, 0.7],
  [2.5, 2.7, 2.9, 2.1, 3.2, 3.4],
];
export const catalog = [
  [0, 3, 6, 4, 17, 19],
  [1, 5, 10, 2, 16, 18],
  [2, 4, 10, 5, 18, 20],
  [3, 7.5, 15, 3, 19, 21],
  [4, 3, 7.5, 2, 15, 17],
  [5, 4.5, 9, 6, 18, 21],
  [3, 9, 12, 0, 12, 15],
  [5, 10, 20, 0, 12, 17],
  [0, 3, 4, 0, 8, 11],
].map(([pic, price, old, stock, start, end], id) => ({
  id,
  pic,
  shop: shops[pic],
  price,
  old,
  stock,
  end,
  time: String(start).padStart(2, "0") + ":00 – " + end + ":00",
  key: (stock ? "item" : "promo") + pic,
  discount: Math.round(100 - (100 * price) / old),
  distance: miles.map((m) => m[pic]),
}));
export type Deal = Omit<(typeof catalog)[number], "id"> & {
  id: string | number;
  title?: string;
  photo?: string;
  shopId?: string;
  logo?: string;
  bio?: string;
  publicPhone?: string;
  shopCategory?: string;
  lat?: number;
  lng?: number;
  address?: string;
  hours?: string;
  category?: string;
  tags?: string[];
  description?: string;
  allergens?: string;
  today?: boolean;
  featured?: boolean;
  starts?: string;
  ends?: string;
  minutes?: number;
  booking?: string;
  rescued?: number;
  days?: number[] | null;
  from?: string;
  to?: string;
  limit?: string | null;
  cap?: number | null;
  used?: number;
  boosted?: number;
  brand?: string;
  serve?: string | null;
  use_by?: string;
  best_before?: string;
  offer?: boolean;
  bag?: boolean;
  flash?: boolean;
  drop?: { floor: number; hours: number } | null;
  base?: number;
  opens?: number;
  grams?: number | null;
  hygiene?: string;
  rating?: number | null;
  ratings?: number;
  stamps?: { goal: number; reward: string } | null;
};
