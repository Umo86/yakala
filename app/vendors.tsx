import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Phone,
  Clock3,
  MapPin,
  Navigation,
  Link2,
  Bell,
  BellRing,
  Store,
  Wheat,
  CakeSlice,
  Leaf,
  Flame,
  Coffee,
  Pizza,
  Settings2,
  Stamp,
} from "lucide-react";
import type { Deal } from "../lib/catalog";
import type { Shop } from "../lib/market";
import { db } from "./account";
import { Rating } from "./perks";
import { Hygiene } from "./safety";
import { Reach } from "./offers";
import { useKilos } from "./daily";
import { ratings } from "../lib/business";
import { useOptions } from "./options";

export function EditShop({
  shop,
  refresh,
}: {
  shop: Shop;
  refresh: () => Promise<void>;
}) {
  const t = useTranslations(),
    [msg, set] = useState("");
  const data = db
    ? shop
    : {
        ...shop,
        ...JSON.parse(sessionStorage.getItem("profile-" + shop.id) || "{}"),
      };
  const food = useOptions().isFood(shop.category);
  return (
    <details className="profileEditor">
      <summary>
        <Settings2 />
        {t("profile")} · {shop.name}
      </summary>
      <form
        className="shop"
        onSubmit={async (e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          const details = {
            hours: String(values.get("hours")).trim(),
            bio: String(values.get("bio")).trim(),
            publicPhone: String(values.get("publicPhone")).replace(
              /[ ()-]/g,
              "",
            ),
            booking: String(values.get("booking")).trim(),
            ...(food
              ? {
                  hygiene: String(values.get("hygiene")),
                  registered:
                    !!data.registered || values.get("registered") === "on",
                }
              : {}),
          };
          if (
            details.hours.length < 3 ||
            (details.booking &&
              !/^https:\/\/\S+\.\S+$/.test(details.booking)) ||
            (details.publicPhone &&
              !/^([+]44|0)\d{9,10}$/.test(details.publicPhone))
          )
            return set("badForm");
          set("busy");
          if (db) {
            const { error } = await db.rpc("profile", {
              shop: shop.id,
              details,
            });
            if (error) return set("failed");
          } else
            sessionStorage.setItem(
              "profile-" + shop.id,
              JSON.stringify(details),
            );
          await refresh();
          set("published");
        }}
      >
        <strong>{shop.name}</strong>
        <p>
          {shop.address}, {shop.postcode}
        </p>
        <p>{t("publicNote")}</p>
        <label>
          {t("bio")}
          <textarea name="bio" maxLength={300} defaultValue={data.bio} />
        </label>
        <label>
          {t("hours")}
          <textarea
            name="hours"
            required
            minLength={3}
            maxLength={350}
            defaultValue={data.hours}
          />
        </label>
        <label>
          {t("publicPhone")}
          <input
            name="publicPhone"
            type="tel"
            defaultValue={data.publicPhone}
            maxLength={24}
          />
        </label>
        <label>
          {t("bookingLink")}
          <input
            name="booking"
            type="url"
            placeholder="https://"
            pattern="https://.+"
            defaultValue={data.booking}
            maxLength={350}
          />
        </label>
        {food && (
          <>
            <label>
              {t("hygiene")}
              <select name="hygiene" defaultValue={data.hygiene || ""}>
                {ratings.map((k) => (
                  <option key={k} value={k}>
                    {!k
                      ? t("hygieneNone")
                      : /^\d$/.test(k)
                        ? t("hygieneOf", { n: k })
                        : t("hygiene_" + k)}
                  </option>
                ))}
              </select>
            </label>
            <p>{t("hygieneHint")}</p>
            {!data.registered && (
              <label className="switch">
                <input type="checkbox" name="registered" />
                {t("registered")}
              </label>
            )}
          </>
        )}
        <button className="primary" disabled={msg === "busy"}>
          {t("update")}
        </button>
        {msg && <p role="status">{t(msg)}</p>}
      </form>
    </details>
  );
}
export function Emblem({ d }: { d: Deal }) {
  const i = d.shopId === "sample" ? 0 : d.pic;
  const Icon = [Wheat, CakeSlice, Leaf, Flame, Coffee, Pizza][i] || Store;
  return (
    <span className={"emblem ink" + i}>
      {d.logo ? <img alt="" src={d.logo} /> : <Icon strokeWidth={1.8} />}
    </span>
  );
}
export type Group = { d: Deal; rows: Deal[]; distance: number };
export function directory(items: Deal[], miles: (d: Deal) => number) {
  const groups = new Map<string, Group>();
  for (const d of items) {
    const key = d.shopId!;
    if (!groups.has(key)) groups.set(key, { d, rows: [], distance: miles(d) });
    groups.get(key)!.rows.push(d);
  }
  return Array.from(groups.values()).sort((a, b) => a.distance - b.distance);
}
type Props = { groups: Group[]; visit: (d: Deal) => void };
export function Banner({
  groups,
  visit,
  children,
}: Props & { children: React.ReactNode }) {
  const [index, set] = useState(0),
    t = useTranslations();
  // Shops chosen by the Yakala team come first, then the nearest.
  groups = [...groups].sort((a, b) => +!!b.d.featured - +!!a.d.featured);
  const featured = groups[index % groups.length]?.d;
  return (
    <section className="banner">
      {featured && <img className="heroPic" src={featured.photo} alt="" />}
      <div className="heroCopy">
        <div>
          {t("headline")} <em>{t("accent")}</em>
        </div>
        {children}
      </div>
      {featured && (
        <div className="heroFoot">
          <button className="spot" onClick={() => visit(featured)}>
            <span>
              <span>{t("feature")}</span>
              {featured.shop}
            </span>
            <ArrowUpRight />
          </button>
          {groups.length > 1 && (
            <div className="row">
              <button
                aria-label={t("previous")}
                onClick={() => set((index + groups.length - 1) % groups.length)}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label={t("next")}
                onClick={() => set((index + 1) % groups.length)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
export function Vendors({
  groups,
  visit,
  full,
  expand,
}: Props & { full: boolean; expand: () => void }) {
  const t = useTranslations();
  return (
    <section id="directory" className="vendors">
      {!full && (
        <div className="row">
          <h2>{t("vendors")}</h2>
          <button onClick={expand}>
            {t("allShops")}
            <ArrowRight />
          </button>
        </div>
      )}
      <div className={full ? "shopGrid" : "shopRail"}>
        {(full ? groups : groups.slice(0, 6)).map(({ d, distance, rows }) => (
          <button key={d.shopId} onClick={() => visit(d)}>
            {full && <img src={d.photo} alt="" />}
            <Emblem d={d} />
            <span>
              <strong>{d.shop}</strong>
              <span>
                {distance} mi · {t("shopCount", { n: rows.length })}
              </span>
              {!!d.ratings && <Rating value={d.rating!} count={d.ratings} />}
              {full && <span>{d.address}</span>}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
export function Storefront({
  group,
  others,
  visit,
  following,
  follow,
}: {
  others: Group[];
  visit: (d: Deal) => void;
  group: Group;
  following: boolean;
  follow: () => void;
}) {
  const { d, rows, distance } = group,
    t = useTranslations(),
    { category, isFood } = useOptions(),
    kilos = useKilos(),
    [copy, set] = useState("");
  return (
    <>
      <section className="storefront">
        <figure
          className={"facade ink" + (d.shopId === "sample" ? 0 : d.pic)}
          aria-hidden="true"
        >
          <svg viewBox="0 0 480 270" preserveAspectRatio="xMidYMid meet">
            <ellipse
              cx="240"
              cy="251"
              rx="204"
              ry="9"
              fill="currentColor"
              opacity=".16"
            />
            <rect
              x="73"
              y="26"
              width="334"
              height="223"
              fill="#fff9e7"
              rx="5"
            />
            <path d="M73 66H407V138H73Z" fill="currentColor" opacity=".16" />
            <rect
              x="67"
              y="18"
              width="346"
              height="52"
              rx="6"
              fill="currentColor"
            />
            <rect
              x="72"
              y="23"
              width="336"
              height="42"
              rx="4"
              fill="none"
              stroke="#fff9e7"
              opacity=".6"
            />
            <text
              x="240"
              y="52"
              fill="#fff9e7"
              fontSize={Math.min(24, 460 / d.shop.length)}
              fontWeight="800"
              textAnchor="middle"
            >
              {d.shop}
            </text>
            <rect
              x="92"
              y="112"
              width="186"
              height="110"
              rx="3"
              fill="currentColor"
            />
            <image
              href={d.photo}
              x="98"
              y="118"
              width="174"
              height="98"
              preserveAspectRatio="xMidYMid slice"
            />
            <path
              d="M155 116V218M215 116V218"
              stroke="currentColor"
              strokeWidth="5"
            />
            <rect x="292" y="111" width="97" height="139" fill="currentColor" />
            <rect x="301" y="120" width="79" height="86" fill="#173b34" />
            <path
              d="M302 175L349 128H365L302 191ZM326 196L379 143V151L334 196Z"
              fill="white"
              opacity=".13"
            />
            <circle cx="305" cy="213" r="4" fill="#ffda84" />
            <path
              d="M70 247H410M88 222H282"
              stroke="currentColor"
              strokeWidth="7"
            />
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                d={
                  "M" +
                  (72 + i * 28) +
                  " 70h28L" +
                  (48 + (i + 1) * 32) +
                  " 106v5a16 14 0 0 1 -32 0v-5Z"
                }
                fill={i % 2 ? "#fffbef" : "currentColor"}
              />
            ))}
            <path
              d="M48 106H432"
              stroke="#382412"
              opacity=".15"
              strokeWidth="3"
            />
            {[64, 416].map((x) => (
              <g key={x} transform={"translate(" + x + " 250)"}>
                <path d="M0 -24Q-19 -68 1 -96Q24 -66 0 -24" fill="#245942" />
                <path d="M0 -22Q-37 -43 -30 -68Q-3 -59 0 -22" fill="#62934d" />
                <path d="M0 -22Q4 -70 34 -73Q35 -42 0 -22" fill="#398358" />
                <path d="M-19 -34H19L14 0H-14Z" fill="#c46541" />
                <rect
                  x="-22"
                  y="-38"
                  width="44"
                  height="8"
                  rx="2"
                  fill="#e28357"
                />
              </g>
            ))}
          </svg>
        </figure>
        <div>
          <div className="row">
            <Emblem d={d} />
            <div>
              <p>
                {category(d.shopCategory || d.category)} · {distance} mi
              </p>
              <h1>{d.shop}</h1>
              {!!d.ratings && <Rating value={d.rating!} count={d.ratings} />}
            </div>
          </div>
          {d.bio && <p className="bio">{d.bio}</p>}
          <p className="row">
            <MapPin />
            {d.address}
          </p>
          <p className="row">
            <Clock3 />
            {d.hours}
          </p>
          {isFood(d.shopCategory || d.category) && (
            <Hygiene value={d.hygiene} />
          )}
          {d.publicPhone && (
            <a className="row" href={"tel:" + d.publicPhone}>
              <Phone />
              {d.publicPhone}
            </a>
          )}
          {d.rescued! >= 1000 && (
            <p className="row stampLine">
              <Leaf />
              {t("shopRescued", { kg: kilos(d.rescued!) })}
            </p>
          )}
          {d.stamps && (
            <p className="row stampLine">
              <Stamp />
              {t("stampOffer", {
                n: d.stamps.goal,
                reward: d.stamps.reward,
              })}
            </p>
          )}
          {db && (
            <>
              <button
                className={"wide followShop" + (following ? "" : " primary")}
                aria-pressed={following}
                onClick={follow}
              >
                {following ? <BellRing /> : <Bell />}
                {t(following ? "following" : "follow")}
              </button>
              {following && <p>{t("followNote")}</p>}
            </>
          )}
          <div className="row storeActions">
            <a
              className="primary row"
              href={
                "https://www.google.com/maps/dir/?api=1&destination=" +
                encodeURIComponent(d.address || "")
              }
              target="_blank"
              rel="noreferrer"
            >
              <Navigation />
              {t("directions")}
            </a>
            <Reach d={{ ...d, publicPhone: undefined }} />
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(location.href);
                  set("copied");
                } catch {
                  set("failed");
                }
              }}
            >
              <Link2 />
              {t(copy || "shareShop")}
            </button>
          </div>
        </div>
      </section>
      {others.length > 0 && (
        <nav className="otherBranches" aria-label={t("otherBranches")}>
          <h2>{t("otherBranches")}</h2>
          {others.map((g) => (
            <button key={g.d.shopId} onClick={() => visit(g.d)}>
              <MapPin />
              <span>
                <strong>{g.d.shop}</strong>
                <span>
                  {g.d.address} · {g.distance} mi
                </span>
              </span>
            </button>
          ))}
        </nav>
      )}
      <h2 className="products">
        {t("shopOffers")} ({rows.length})
      </h2>
    </>
  );
}
