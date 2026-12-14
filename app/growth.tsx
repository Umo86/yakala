import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Link as LinkIcon,
  MessageCircle,
  Plus,
  RotateCcw,
  Store,
  UserPlus,
} from "lucide-react";
import { db, problem } from "./account";
import { PaperLinks } from "./legal";
import { pounds } from "./reservations";
import { type Details } from "../lib/business";
import { useOptions } from "./options";
import { london, type Shop } from "../lib/market";

const INVITED = "yakala-shop-invite";
/** Remembers which shop sent this owner here, until they apply. */
export function keepShopInvite() {
  const url = new URL(location.href),
    code = url.searchParams.get("shop");
  if (code === null) return;
  if (/^[A-Z0-9]{8}$/i.test(code)) localStorage.setItem(INVITED, code);
  url.searchParams.delete("shop");
  history.replaceState(null, "", url.pathname + url.search + url.hash);
}
export const shopInvite = () => localStorage.getItem(INVITED);

export type Start = Partial<Details> & { claim?: string };
type Profile = {
  id: string;
  name: string;
  category: string;
  address: string;
  postcode: string;
  hours: string;
};

/** The page for shop owners. With a claim it is about one prepared profile. */
export function Join({
  claim,
  back,
  start,
  mine,
}: {
  claim: string;
  back: () => void;
  start: (details: Start) => void;
  mine: (() => void) | null;
}) {
  const { category, cost } = useOptions();
  const t = useTranslations(),
    [shop, setShop] = useState<Profile | null>(null),
    [gone, setGone] = useState(false);
  useEffect(() => {
    setShop(null);
    setGone(false);
    if (!claim || !db) return;
    let live = true;
    db.rpc("claims", { id: claim }).then(({ data }) => {
      if (!live) return;
      if (data?.[0]) setShop(data[0]);
      else setGone(true);
    });
    return () => {
      live = false;
    };
  }, [claim]);
  const apply = () => {
    if (!shop) return start({});
    const { id, ...details } = shop;
    start({ ...details, claim: id });
  };
  const action = (
    <button className="primary" onClick={apply}>
      {t(shop ? "claimYes" : "joinStart")}
    </button>
  );
  return (
    <div className="business joinPage">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      {gone && <p className="notice">{t("claimGone")}</p>}
      {shop ? (
        <>
          <h1>{t("claimTitle", { shop: shop.name })}</h1>
          <p className="lead">{t("claimIntro")}</p>
          <article className="shop row">
            <Store />
            <div>
              <h2>{shop.name}</h2>
              <p>
                {category(shop.category)} · {shop.address}, {shop.postcode}
              </p>
              {shop.hours && <p>{shop.hours}</p>}
            </div>
          </article>
        </>
      ) : (
        <>
          <h1>{t("joinTitle")}</h1>
          <p className="lead">{t("joinIntro")}</p>
        </>
      )}
      <div className="row">
        {action}
        {mine && (
          <button className="link" onClick={mine}>
            {t("mine")}
          </button>
        )}
      </div>
      <p>{t("joinPrice", cost())}</p>
      <h2>{t("joinHow")}</h2>
      <ol className="steps">
        {[1, 2, 3].map((n) => (
          <li key={n}>
            <strong>{t("joinStep" + n)}</strong>
            <p>{t("joinStep" + n + "Body")}</p>
          </li>
        ))}
      </ol>
      <h2>{t("joinWhy")}</h2>
      <ul className="ticks">
        {[1, 2, 3, 4].map((n) => (
          <li key={n}>
            <Check aria-hidden="true" />
            {t("joinGain" + n)}
          </li>
        ))}
      </ul>
      {action}
      <PaperLinks apart />
    </div>
  );
}

/** Shops that have not joined, if Yakala has chosen to show any. */
export function Unclaimed({ open }: { open: (id: string) => void }) {
  const { category } = useOptions();
  const t = useTranslations(),
    [rows, setRows] = useState<Profile[]>([]);
  useEffect(() => {
    let live = true;
    db!.rpc("claims").then(({ data }) => {
      if (live && data) setRows(data);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!rows.length) return null;
  return (
    <section className="unclaimed">
      <h2>{t("notJoined")}</h2>
      <p>{t("notJoinedHint")}</p>
      {rows.map((s) => (
        <div className="orderRow" key={s.id}>
          <Store />
          <div>
            <strong>{s.name}</strong>
            <p>
              {category(s.category)} · {s.postcode}
            </p>
          </div>
          <button
            className="ml-auto"
            aria-label={t("claimThis") + ": " + s.name}
            onClick={() => open(s.id)}
          >
            {t("claimThis")}
          </button>
        </div>
      ))}
    </section>
  );
}

/** The shop's latest products. One tap fills in the whole form. */
export function PostAgain({
  shop,
  count,
  pick,
}: {
  shop: Shop;
  count: unknown;
  pick: (deal: any) => void;
}) {
  const t = useTranslations(),
    [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    let live = true;
    db!.rpc("recent_posts", { shop: shop.id }).then(({ data }) => {
      if (live && data) setRows(data);
    });
    return () => {
      live = false;
    };
  }, [shop.id, count]);
  if (!rows.length || shop.enabled === false) return null;
  return (
    <section className="again">
      <h2 className="row">
        <RotateCcw />
        {t("postAgain")}
      </h2>
      <p>{t("postAgainHint")}</p>
      <div className="againRow">
        {rows.map((r) => (
          <button
            key={r.title}
            aria-label={t("postAgain") + ": " + r.title}
            onClick={() => pick(r)}
          >
            <img src={r.photo} alt="" />
            <strong>{r.title}</strong>
            <span>{pounds(r.price)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

const times = Array.from(
  { length: 30 },
  (_, i) =>
    String(7 + Math.floor(i / 2)).padStart(2, "0") + (i % 2 ? ":30" : ":00"),
);
/** When the shop is reminded to post. */
export function Nudge({
  shop,
  change,
}: {
  shop: Shop;
  change: (s: Partial<Shop>) => void;
}) {
  const t = useTranslations(),
    [error, setError] = useState("");
  return (
    <div className="feature">
      <label>
        {t("nudge")}
        <select
          value={shop.nudge || "auto"}
          onChange={async (e) => {
            const at = e.target.value;
            const { error } = await db!.rpc("set_nudge", { shop: shop.id, at });
            setError(error ? problem(error) : "");
            if (!error) change({ nudge: at });
          }}
        >
          <option value="auto">{t("nudgeAuto")}</option>
          <option value="off">{t("nudgeOff")}</option>
          {times.map((k) => (
            <option key={k} value={k}>
              {t("nudgeAt", { time: k })}
            </option>
          ))}
        </select>
      </label>
      <p>{t("nudgeHint")}</p>
      {error && <p role="alert">{t(error)}</p>}
    </div>
  );
}

/** What the shop did in one month, next to the month before. */
export function MonthReport({ shop, opened }: { shop: Shop; opened: boolean }) {
  const t = useTranslations(),
    locale = useLocale();
  const months = Array.from({ length: 13 }, (_, i) => {
    const [y, m] = london().slice(0, 7).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7);
  });
  const [open, setOpen] = useState(opened),
    [month, setMonth] = useState(months[1]),
    [data, setData] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    setData(null);
    setError("");
    db!.rpc("shop_month", { shop: shop.id, month }).then(({ data, error }) => {
      if (!live) return;
      if (error) setError(problem(error));
      else setData(data);
    });
    return () => {
      live = false;
    };
  }, [open, month, shop.id]);
  const name = (k: string) =>
    new Date(k + "-15").toLocaleDateString(
      locale === "tr" ? "tr-TR" : "en-GB",
      {
        month: "long",
        year: "numeric",
      },
    );
  const kilos = (grams: number) =>
    (grams / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) + " kg";
  const plain = (n: number) => String(n);
  const rows: [string, string, (n: number) => string][] = [
    ["monthCustomers", "customers", plain],
    ["newCustomers", "fresh", plain],
    ["takings", "revenue", pounds],
    ["soldItems", "items", plain],
    ["foodSaved", "grams", kilos],
    ["dealsPosted", "posts", plain],
    ["st_missed", "missed", plain],
  ];
  const empty = data && !data.now.posts && !data.now.orders && !data.now.missed;
  return (
    <details
      className="profileEditor"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <CalendarDays />
        {t("monthReport")}
      </summary>
      <div className="shop">
        <label>
          {t("chooseMonth")}
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((k) => (
              <option key={k} value={k}>
                {name(k)}
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{t(error)}</p>}
        {!data && !error && <p role="status">{t("busy")}</p>}
        {empty && <p>{t("monthEmpty")}</p>}
        {data && !empty && (
          <>
            <dl className="figures">
              {rows.map(([label, key, show]) => (
                <div key={key}>
                  <dt>{t(label)}</dt>
                  <dd>{show(data.now[key])}</dd>
                  <dd className="before">
                    {t("monthBefore", { n: show(data.before[key]) })}
                  </dd>
                </div>
              ))}
            </dl>
            {data.best.length > 0 && (
              <>
                <h3>{t("bestDeals")}</h3>
                <ol className="best">
                  {data.best.map((b: any) => (
                    <li key={b.title}>
                      <span>{b.title}</span>
                      <span>
                        {t("soldCount", { n: b.items })} · {pounds(b.revenue)}
                      </span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <p>{t("foodSavedHint")}</p>
          </>
        )}
      </div>
    </details>
  );
}

/** A link for another shop. The owner gets a free month when that shop starts posting. */
export function InviteShop({ shop }: { shop: Shop }) {
  const { cost } = useOptions();
  const t = useTranslations(),
    [open, setOpen] = useState(false),
    [data, setData] = useState<any>(null),
    [copied, setCopied] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    db!.rpc("shop_invites", { shop: shop.id }).then(({ data, error }) => {
      if (error) setError(problem(error));
      else setData(data);
    });
  }, [open, shop.id]);
  const link = data && location.origin + "/?shop=" + data.code + "#business";
  return (
    <details
      className="profileEditor"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <UserPlus />
        {t("inviteShop")}
      </summary>
      <div className="shop">
        <p>{t("inviteShopHint")}</p>
        {error && <p role="alert">{t(error)}</p>}
        {data && (
          <>
            <div className="row">
              <button
                className="primary"
                onClick={() =>
                  window.open(
                    "https://wa.me/?text=" +
                      encodeURIComponent(
                        t("inviteShopText", cost()) + " " + link,
                      ),
                    "_blank",
                    "noopener",
                  )
                }
              >
                <MessageCircle />
                WhatsApp
              </button>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                  } catch {
                    setError("failed");
                  }
                }}
              >
                <LinkIcon />
                {t("copyInvite")}
              </button>
            </div>
            {copied && <p role="status">{t("copied")}</p>}
            <p>
              {t("inviteShopCount", {
                waiting: data.waiting,
                earned: data.earned,
              })}
            </p>
          </>
        )}
      </div>
    </details>
  );
}

/** Where the team prepares profiles for shops that have not joined yet. */
export function Prospects({
  rows,
  act,
}: {
  rows: any[];
  act: (action: string, body: object) => Promise<boolean>;
}) {
  const { category, pick } = useOptions();
  const t = useTranslations(),
    [adding, setAdding] = useState(false),
    [sure, setSure] = useState(""),
    [copied, setCopied] = useState(""),
    [busy, setBusy] = useState(false);
  const link = useCallback(
    (id: string) => location.origin + "/#claim/" + id,
    [],
  );
  return (
    <>
      <p>{t("prospectsHint")}</p>
      {!adding ? (
        <button className="primary" onClick={() => setAdding(true)}>
          <Plus />
          {t("addProspect")}
        </button>
      ) : (
        <form
          className="shop"
          onSubmit={async (e) => {
            e.preventDefault();
            const details = Object.fromEntries(new FormData(e.currentTarget));
            setBusy(true);
            if (await act("add_prospect", { details })) setAdding(false);
            setBusy(false);
          }}
        >
          <label>
            {t("name")}
            <input name="name" required minLength={2} maxLength={90} />
          </label>
          <label>
            {t("category")}
            <select name="category">
              {pick().map((k) => (
                <option key={k} value={k}>
                  {category(k)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("address")}
            <input name="address" required minLength={5} maxLength={180} />
          </label>
          <label>
            {t("postcode")}
            <input
              name="postcode"
              required
              maxLength={10}
              pattern="[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}"
            />
          </label>
          <label>
            {t("prospectPhone")}
            <input
              name="phone"
              type="tel"
              maxLength={24}
              pattern="(\+44|0)[0-9 ]{9,14}"
            />
          </label>
          <label>
            {t("prospectHours")}
            <input name="hours" maxLength={350} />
          </label>
          <div className="row">
            <button className="primary" disabled={busy}>
              {t(busy ? "busy" : "addProspect")}
            </button>
            <button type="button" onClick={() => setAdding(false)}>
              {t("cancel")}
            </button>
          </div>
        </form>
      )}
      {!rows.length && <p>{t("noMatch")}</p>}
      {rows.map((s) => (
        <article className="shop" key={s.id}>
          <div className="row">
            <h2>{s.name}</h2>
            {!!s.claimed && <span className="badge">{t("claimed")}</span>}
          </div>
          <p>
            {category(s.category)} · {s.address}, {s.postcode}
            {s.phone && " · " + s.phone}
          </p>
          {!s.claimed && (
            <label className="switch">
              <input
                type="checkbox"
                checked={!!s.shown}
                onChange={(e) =>
                  act("show_prospect", { target: s.id, on: e.target.checked })
                }
              />
              {t("showProspect")}
            </label>
          )}
          <div className="row">
            {!s.claimed && (
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(link(s.id));
                  setCopied(s.id);
                }}
              >
                <LinkIcon />
                {t("claimLink")}
              </button>
            )}
            <button
              className="danger"
              aria-label={
                t(sure === s.id ? "sureDelete" : "delete") + ": " + s.name
              }
              onClick={() =>
                sure === s.id
                  ? act("drop_prospect", { target: s.id })
                  : setSure(s.id)
              }
            >
              {t(sure === s.id ? "sureDelete" : "delete")}
            </button>
          </div>
          {copied === s.id && <p role="status">{t("copied")}</p>}
        </article>
      ))}
    </>
  );
}
