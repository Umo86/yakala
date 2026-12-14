import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck, Check, Phone } from "lucide-react";
import { db, problem } from "./account";
import type { Deal } from "../lib/catalog";
import { openNow } from "../lib/features";
import { london } from "../lib/market";

/** "Mon", "Tue"… in the reader's language. 1 January 2024 was a Monday. */
function useDays() {
  const locale = useLocale() === "tr" ? "tr-TR" : "en-GB";
  return (n: number, weekday: "short" | "long" = "short") =>
    new Intl.DateTimeFormat(locale, { weekday, timeZone: "UTC" }).format(
      Date.UTC(2024, 0, n),
    );
}
/** When a deal is on: "Mon–Fri 12:00–15:00", or its start and end. */
export function useWhen() {
  const t = useTranslations(),
    day = useDays();
  return (d: Deal) => {
    if (!d.days) return d.time;
    const n = d.days.length,
      run = n > 2 && d.days[n - 1] - d.days[0] === n - 1;
    return (
      (n === 7
        ? t("everyDay")
        : run
          ? day(d.days[0]) + "–" + day(d.days[n - 1])
          : d.days.map((x) => day(x)).join(", ")) +
      " " +
      d.from +
      "–" +
      d.to
    );
  };
}

/** The shop's phone and booking page. */
export function Reach({ d }: { d: Deal }) {
  const t = useTranslations();
  return (
    <>
      {d.publicPhone && (
        <a href={"tel:" + d.publicPhone}>
          <Phone />
          {t("callShop")}
        </a>
      )}
      {d.booking?.startsWith("https://") && (
        <a href={d.booking} target="_blank" rel="noreferrer">
          <CalendarCheck />
          {t("bookTable")}
        </a>
      )}
    </>
  );
}

/** What limits an offer, in words. */
export function Limits({ d }: { d: Deal }) {
  const t = useTranslations(),
    locale = useLocale();
  const date = new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", {
    timeZone: "Europe/London",
    day: "numeric",
    month: "long",
  });
  return (
    <>
      {d.days && d.ends && (
        <p>{t("untilDate", { date: date.format(Date.parse(d.ends)) })}</p>
      )}
      {d.limit && <p>{t("limit_" + d.limit)}</p>}
      {!!d.cap && (
        <p>{t("usesLeft", { n: Math.max(0, d.cap - (d.used || 0)) })}</p>
      )}
    </>
  );
}

/** The screen a customer shows in the shop. Limited offers are used up here. */
export function OfferPass({
  d,
  title,
  signIn,
  changed,
}: {
  d: Deal;
  title: string;
  signIn: (() => void) | null;
  changed: () => void;
}) {
  const t = useTranslations(),
    when = useWhen(),
    [until, setUntil] = useState(0),
    [now, setNow] = useState(() => Date.now()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const limited = !!db && !!(d.limit || d.cap),
    open =
      (!d.starts || Date.parse(d.starts) <= now) &&
      (!d.days || openNow(d, now)),
    left = Math.max(0, Math.ceil((until - now) / 1000));
  async function use() {
    if (signIn) return signIn();
    setBusy(true);
    const { data, error } = await db!.rpc("use_offer", { target: d.id });
    setBusy(false);
    setError(error ? problem(error) : "");
    if (data) {
      setNow(Date.now());
      setUntil(data.until);
      changed();
    }
  }
  return (
    <div className="empty offerPass">
      <h2>{d.shop}</h2>
      <p>{t("offerLabel")}</p>
      <h1>{title}</h1>
      <strong>£{d.price.toFixed(2)}</strong>
      <p>{when(d)}</p>
      {limited && left > 0 ? (
        <div className="pass">
          <Check />
          <strong>{t("offerUsed")}</strong>
          <span role="timer">
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </span>
        </div>
      ) : limited ? (
        <>
          <Limits d={d} />
          <p>{t("useHint")}</p>
          {error && <p role="alert">{t(error)}</p>}
          <button
            className="wide primary"
            disabled={busy || !open}
            onClick={use}
          >
            {t(busy ? "busy" : open ? "useOffer" : "offer_closed")}
          </button>
        </>
      ) : (
        !open && <p role="alert">{t("offer_closed")}</p>
      )}
      {!db && <p>{t("demo")}</p>}
    </div>
  );
}

/** Extra questions on the posting form for offers shown in the shop. */
export function OfferFields({ d }: { d: Deal | null }) {
  const t = useTranslations(),
    day = useDays(),
    [repeat, setRepeat] = useState(!!d?.days);
  return (
    <div className="extra">
      <label className="switch">
        <input
          type="checkbox"
          name="repeat"
          checked={repeat}
          onChange={(e) => {
            setRepeat(e.target.checked);
            // A new deal ends in two hours, which makes no sense for a weekly offer.
            const end = e.target.form!.elements.namedItem(
              "ends",
            ) as HTMLInputElement;
            const week = london(new Date(Date.now() + 7 * 86400000));
            if (e.target.checked && end.value < week)
              end.value = london(new Date(Date.now() + 28 * 86400000));
          }}
        />
        {t("repeat")}
      </label>
      {repeat && (
        <>
          <fieldset className="days">
            <legend>{t("repeatDays")}</legend>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <label key={n}>
                <input
                  type="checkbox"
                  name="day"
                  value={n}
                  aria-label={day(n, "long")}
                  defaultChecked={d?.days ? d.days.includes(n) : n < 6}
                />
                <span>{day(n)}</span>
              </label>
            ))}
          </fieldset>
          <div className="pair">
            <label>
              {t("repeatFrom")}
              <input
                name="day_from"
                type="time"
                required
                defaultValue={d?.from || "12:00"}
              />
            </label>
            <label>
              {t("repeatTo")}
              <input
                name="day_to"
                type="time"
                required
                defaultValue={d?.to || "15:00"}
              />
            </label>
          </div>
          <p>{t("repeatHint")}</p>
        </>
      )}
      <label>
        {t("limitEach")}
        <select name="limit" defaultValue={d?.limit || ""}>
          <option value="">{t("limitNone")}</option>
          <option value="once">{t("limit_once")}</option>
          <option value="daily">{t("limit_daily")}</option>
        </select>
      </label>
      <label>
        {t("limitAll")}
        <input
          name="cap"
          type="number"
          min="1"
          max="9999"
          placeholder={t("limitNone")}
          defaultValue={d?.cap || ""}
        />
      </label>
      <p>{t("limitHint")}</p>
    </div>
  );
}
/** Reads the questions above, or throws when the days or times make no sense. */
export function offerDetails(data: FormData) {
  const v = (k: string) => String(data.get(k) || "");
  const days = data.get("repeat") ? data.getAll("day").map(Number) : null;
  if (days && (!days.length || v("day_from") >= v("day_to")))
    throw Error("badDays");
  return {
    days,
    from: days && v("day_from"),
    to: days && v("day_to"),
    limit: v("limit") || null,
    cap: +v("cap") || null,
  };
}
