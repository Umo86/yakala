import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Bell,
  Check,
  Award,
  Image,
  MessageCircle,
  TrendingUp,
  Zap,
} from "lucide-react";
import { db } from "./account";
import { products } from "../lib/products";
import type { Deal } from "../lib/catalog";
import type { Point, Shop } from "../lib/market";
import { badge, story } from "../lib/share";
import { useWhen } from "./offers";

/** "Flash deal · 42:10", counting down to the end. */
export function Countdown({ end }: { end: number }) {
  const t = useTranslations(),
    [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.floor((end - now) / 1000)),
    two = (n: number) => String(n).padStart(2, "0"),
    hours = Math.floor(left / 3600),
    minutes = Math.floor(left / 60) % 60;
  return (
    <small className="flash">
      <Zap size={14} />
      {t("flash")}
      {/* The end time is also on the card, so screen readers skip the ticking. */}
      <span aria-hidden="true">
        {hours ? hours + ":" + two(minutes) : minutes}:{two(left % 60)}
      </span>
    </small>
  );
}

/** "4.2 kg", or "4,2 kg" in Turkish. */
export function useKilos() {
  const locale = useLocale();
  return (grams: number) =>
    (grams / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) + " kg";
}
/** Opens the phone's share sheet with a picture, or saves it where there is none. */
async function send(file: File, text: string) {
  if (navigator.canShare?.({ files: [file] }))
    try {
      await navigator.share({ files: [file], text });
      return "";
    } catch (e: any) {
      if (e.name === "AbortError") return "";
    }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return "pictureSaved";
}
/** A picture of the food saved by a customer, or by a shop when it is named. */
export function ShareBadge({ grams, shop }: { grams: number; shop?: string }) {
  const t = useTranslations(),
    kg = useKilos()(grams),
    [note, setNote] = useState("");
  return (
    <div className="share">
      <button
        disabled={note === "busy"}
        onClick={async () => {
          setNote("busy");
          try {
            setNote(
              await send(
                await badge({ big: kg, line: t("badgeLine"), who: shop }),
                (shop ? t("badgeShop", { shop, kg }) : t("badgeMine", { kg })) +
                  " " +
                  location.origin,
              ),
            );
          } catch {
            setNote("pictureFailed");
          }
        }}
      >
        <Award />
        {t("shareBadge")}
      </button>
      {note && <p role="status">{t(note)}</p>}
    </div>
  );
}
/** Send a deal to friends on WhatsApp, or as a picture for Instagram. */
export function Share({ d, title }: { d: Deal; title: string }) {
  const t = useTranslations(),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    when = useWhen();
  const price = "£" + d.price.toFixed(2),
    was = "£" + d.old.toFixed(2);
  const text = t("dealText", { title, shop: d.shop, price, was });
  const link = () => location.origin + "/#deal/" + d.id;
  async function picture() {
    setBusy(true);
    setNote("");
    try {
      const file = await story({
        photo: d.photo!,
        title,
        shop: d.shop,
        price,
        was,
        when: when(d),
      });
      setNote(await send(file, text + " " + link()));
    } catch {
      setNote("pictureFailed");
    }
    setBusy(false);
  }
  return (
    <div className="share">
      <strong>{t("shareDeal")}</strong>
      <div className="row">
        <button
          onClick={() =>
            window.open(
              "https://wa.me/?text=" + encodeURIComponent(text + " " + link()),
              "_blank",
              "noopener",
            )
          }
        >
          <MessageCircle />
          WhatsApp
        </button>
        <button disabled={busy} onClick={picture}>
          <Image />
          {t(busy ? "busy" : "storyPicture")}
        </button>
      </div>
      {note && <p role="status">{t(note)}</p>}
    </div>
  );
}

/** Products to follow with one tap. */
export function Wishes({
  list = products,
  chosen,
  toggle,
}: {
  list?: string[];
  chosen: string[];
  toggle: (product: string, on: boolean) => void;
}) {
  const t = useTranslations();
  return (
    <div className="wishes">
      {list.map((k) => {
        const on = chosen.includes(k);
        return (
          <button key={k} aria-pressed={on} onClick={() => toggle(k, !on)}>
            {on ? <Check size={16} /> : <Bell size={16} />}
            {t("p_" + k)}
          </button>
        );
      })}
    </div>
  );
}

export type Place = Point & { name: string };
/** The switch for flash deals within a mile of the place chosen on the map. */
export function FlashNear({
  near,
  place,
  save,
}: {
  near: string | null;
  place: Place;
  save: (body: object) => void;
}) {
  const t = useTranslations();
  return (
    <>
      <label className="switch">
        <input
          type="checkbox"
          checked={near !== null}
          onChange={(e) => save({ on: e.target.checked, ...place })}
        />
        {t("flashWithin", { place: (near ?? place.name) || t("here") })}
      </label>
      {near !== null && near !== place.name && (
        <button className="link" onClick={() => save({ on: true, ...place })}>
          {t("flashMove", { place: place.name || t("here") })}
        </button>
      )}
    </>
  );
}

type Wanted = { product: string; people: number; live: boolean };
/** What customers are waiting for, so shops know what to post. */
export function MostWanted({ shop }: { shop: Shop }) {
  const t = useTranslations(),
    [rows, setRows] = useState<Wanted[] | null>(null),
    [error, setError] = useState(false);
  async function load() {
    const { data, error } = await db!.rpc("most_wanted", { shop: shop.id });
    setError(!!error);
    if (data) setRows(data);
  }
  return (
    <details
      className="profileEditor"
      onToggle={(e) => e.currentTarget.open && load()}
    >
      <summary>
        <TrendingUp />
        {t("mostWanted")}
      </summary>
      <div className="shop wanted">
        <p>{t("wantedHint")}</p>
        {error && <p role="alert">{t("failed")}</p>}
        {!rows && !error && <p role="status">{t("busy")}</p>}
        {rows?.length === 0 && <p>{t("wantedNone")}</p>}
        {!!rows?.length && (
          <ol>
            {rows.map((r) => (
              <li key={r.product}>
                <strong>{t("p_" + r.product)}</strong>
                <span>{t("wantedBy", { n: r.people })}</span>
                {!r.live && <span className="badge">{t("wantedGap")}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
