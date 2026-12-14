import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Search } from "lucide-react";
import { db, problem } from "./account";
import { pounds, useMoment } from "./reservations";
import { Prospects } from "./growth";
import { Categories, Plans, Weeks } from "./plans";

const tabs = [
  "dash",
  "weeks",
  "reports",
  "shops",
  "prospects",
  "customers",
  "appeals",
  "deals",
  "reviews",
  "categories",
  "plans",
  "settings",
  "log",
];
type Act = (action: string, body: object) => Promise<boolean>;
/** The connected admin panel. Every action is checked and logged by the server. */
export default function Admin({
  back,
  review,
  changed,
}: {
  back: () => void;
  review: () => void;
  changed: () => void;
}) {
  const t = useTranslations(),
    [tab, setTab] = useState("dash"),
    [search, setSearch] = useState(""),
    [asked, setAsked] = useState(""),
    [data, setData] = useState<any>(null),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const source = {
    dash: "admin_stats",
    weeks: "admin_weeks",
    categories: "admin_categories",
    plans: "admin_plans",
    shops: "admin_shops",
    prospects: "admin_prospects",
    customers: "admin_customers",
    deals: "admin_deals",
    reports: "admin_reports",
    appeals: "admin_appeals",
    reviews: "admin_reviews",
    settings: "admin_settings",
    log: "admin_log",
  }[tab]!;
  const load = useCallback(async () => {
    const { data, error } = await db!.rpc(source, { search: asked });
    if (error) setError(problem(error));
    else setData({ tab, value: data });
  }, [source, asked, tab]);
  useEffect(() => {
    // Ignore a slow answer for a tab the admin has already left.
    let live = true;
    setData(null);
    db!.rpc(source, { search: asked }).then(({ data, error }) => {
      if (!live) return;
      if (error) setError(problem(error));
      else setData({ tab, value: data });
    });
    return () => {
      live = false;
    };
  }, [source, asked, tab]);
  const act: Act = async (action, body) => {
    setError("");
    setMessage("");
    const { error } = await db!.rpc("admin_" + action, body);
    if (error) setError(problem(error));
    else setMessage("saved_ok");
    await load();
    changed();
    return !error;
  };
  const value = data?.tab === tab ? data.value : null;
  const searchable = [
    "shops",
    "prospects",
    "customers",
    "deals",
    "reviews",
  ].includes(tab);
  const move = (k: string) => {
    setTab(k);
    setSearch("");
    setAsked("");
    setError("");
    setMessage("");
  };
  return (
    <div className="business admin">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      <h1>{t("admin")}</h1>
      <div className="row sections">
        {tabs.map((k) => (
          <button aria-pressed={tab === k} key={k} onClick={() => move(k)}>
            {t(k)}
          </button>
        ))}
      </div>
      {searchable && (
        <form
          className="row codeForm"
          onSubmit={(e) => {
            e.preventDefault();
            setAsked(search.trim());
          }}
        >
          <input
            type="search"
            aria-label={t("find_" + tab)}
            placeholder={t("find_" + tab)}
            minLength={tab === "customers" ? 3 : undefined}
            maxLength={80}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button>
            <Search />
            {t("find")}
          </button>
        </form>
      )}
      {error && <p role="alert">{t(error)}</p>}
      {message && (
        <p role="status" className="notice">
          {t(message)}
        </p>
      )}
      {!value && !error && <p role="status">{t("busy")}</p>}
      {value && tab === "dash" && (
        <Stats s={value} review={review} move={move} />
      )}
      {value && searchable && tab !== "prospects" && !value.length && (
        <p>{t(tab === "customers" && !asked ? "customersHint" : "noMatch")}</p>
      )}
      {value &&
        tab === "shops" &&
        value.map((b: any) => <ShopRow key={b.id} b={b} act={act} />)}
      {value && tab === "prospects" && <Prospects rows={value} act={act} />}
      {value &&
        tab === "customers" &&
        value.map((c: any) => <CustomerRow key={c.id} c={c} act={act} />)}
      {value &&
        tab === "deals" &&
        value.map((d: any) => <DealRow key={d.id} d={d} act={act} />)}
      {value && tab === "reports" && !value.length && <p>{t("noReports")}</p>}
      {value &&
        tab === "reports" &&
        value.map((r: any) => <ReportRow key={r.id} r={r} act={act} />)}
      {value && tab === "appeals" && !value.length && <p>{t("noAppeals")}</p>}
      {value &&
        tab === "appeals" &&
        value.map((s: any) => <AppealRow key={s.id} s={s} act={act} />)}
      {value &&
        tab === "reviews" &&
        value.map((r: any) => <ReviewRow key={r.id} r={r} act={act} />)}
      {value && tab === "settings" && <Rules s={value} act={act} />}
      {value && tab === "weeks" && <Weeks rows={value} />}
      {value && tab === "categories" && <Categories rows={value} act={act} />}
      {value && tab === "plans" && <Plans value={value} act={act} />}
      {value && tab === "log" && <Log rows={value} />}
    </div>
  );
}
function Stats({
  s,
  review,
  move,
}: {
  s: any;
  review: () => void;
  move: (tab: string) => void;
}) {
  const t = useTranslations(),
    done = s.collected + s.missed;
  const share = (n: number) =>
    done ? Math.round((100 * n) / done) + "%" : "—";
  return (
    <>
      {s.pending > 0 && (
        <button className="primary" onClick={review}>
          {t("toReview", { n: s.pending })}
        </button>
      )}
      {s.reports > 0 && (
        <button className="primary" onClick={() => move("reports")}>
          {t("toReports", { n: s.reports })}
        </button>
      )}
      {s.appeals > 0 && (
        <button className="primary" onClick={() => move("appeals")}>
          {t("toAppeals", { n: s.appeals })}
        </button>
      )}
      {s.reported > 0 && (
        <button className="primary" onClick={() => move("reviews")}>
          {t("toReported", { n: s.reported })}
        </button>
      )}
      <p>{t("last30")}</p>
      <div className="cards stats">
        {[
          ["st_customers", s.customers],
          ["st_shops", s.shops],
          ["st_deals", s.deals],
          ["st_reservations", s.reservations],
          ["st_rate", share(s.collected)],
          ["st_missed", share(s.missed)],
        ].map(([k, n]) => (
          <article className="info" key={k}>
            {t(k)}
            <strong>{n}</strong>
          </article>
        ))}
      </div>
    </>
  );
}
/** A button that asks for a reason, and confirmation, before it does anything. */
function Ask({
  label,
  hint,
  run,
  option,
}: {
  label: string;
  hint: string;
  run: (note: string, option: boolean) => Promise<boolean>;
  option?: string;
}) {
  const t = useTranslations(),
    [open, setOpen] = useState(false),
    [note, setNote] = useState(""),
    [extra, setExtra] = useState(true),
    [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button className="danger" onClick={() => setOpen(true)}>
        {t(label)}
      </button>
    );
  return (
    <form
      className="decision"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        if (await run(note.trim(), extra)) setOpen(false);
        setBusy(false);
      }}
    >
      <p>{t(hint)}</p>
      <label>
        {t("why")}
        <textarea
          required
          minLength={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {option && (
        <label className="switch">
          <input
            type="checkbox"
            checked={extra}
            onChange={(e) => setExtra(e.target.checked)}
          />
          {t(option)}
        </label>
      )}
      <div className="row">
        <button className="danger" disabled={busy || note.trim().length < 3}>
          {t(label)}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
function ShopRow({ b, act }: { b: any; act: Act }) {
  const t = useTranslations(),
    locale = useLocale(),
    [until, setUntil] = useState(
      b.free_until > Date.now()
        ? new Date(b.free_until).toISOString().slice(0, 10)
        : "",
    );
  const date = (ms: number) =>
    new Date(ms).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", {
      timeZone: "UTC",
    });
  return (
    <article className="shop">
      <div className="row">
        <h2>{b.name}</h2>
        <span
          className={
            "badge " +
            (b.suspended ? "st_expired" : b.live ? "" : "st_cancelled")
          }
        >
          {t(b.suspended ? "isSuspended" : b.live ? "isLive" : "notLive")}
        </span>
      </div>
      <p>
        {b.postcode} · {b.email}
      </p>
      {b.suspend_reason && <p className="notice">{b.suspend_reason}</p>}
      <p>
        {b.free_until > Date.now()
          ? t("freeTo", { date: date(b.free_until) })
          : b.branch
            ? t("isBranch")
            : b.status === "trialing"
              ? t("trialTo", { date: date(b.trial_end) })
              : b.status === "active"
                ? t("paidTo", { date: date(b.period_end) })
                : t("noPlan")}
      </p>
      <form
        className="row codeForm"
        onSubmit={(e) => {
          e.preventDefault();
          act("free_period", { target: b.id, until });
        }}
      >
        <label>
          {t("freeUntilDate")}
          <input
            type="date"
            value={until}
            min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
            max={new Date(Date.now() + 730 * 86400000)
              .toISOString()
              .slice(0, 10)}
            onChange={(e) => setUntil(e.target.value)}
          />
        </label>
        <button>{t("save_changes")}</button>
      </form>
      <label className="switch">
        <input
          type="checkbox"
          checked={!!b.featured}
          onChange={(e) =>
            act("feature", { target: b.id, on: e.target.checked })
          }
        />
        {t("featureShop")}
      </label>
      {b.suspended ? (
        <button onClick={() => act("restore_shop", { target: b.id })}>
          {t("restore")}
        </button>
      ) : (
        <Ask
          label="suspend"
          hint="suspendShopHint"
          run={(note) => act("suspend_shop", { target: b.id, note })}
        />
      )}
    </article>
  );
}
function CustomerRow({ c, act }: { c: any; act: Act }) {
  const t = useTranslations(),
    moment = useMoment();
  return (
    <article className="shop">
      <div className="row">
        <h2>{c.email}</h2>
        {!!c.suspended && (
          <span className="badge st_expired">{t("isSuspended")}</span>
        )}
      </div>
      <p>{t("madeReservations", { n: c.reservations })}</p>
      {c.banned_until > Date.now() && (
        <p className="notice">
          {t("pausedUntil", { date: moment(c.banned_until) })}
        </p>
      )}
      <h3>{t("activeStrikes", { n: c.strikes.length })}</h3>
      {c.strikes.map((s: any) => (
        <div className="strike" key={s.id}>
          <p>
            <strong>{s.title}</strong> · {t("st_" + s.status)} ·{" "}
            {moment(s.created)}
          </p>
          <Ask
            label="waive"
            hint="waiveHint"
            run={(note) => act("waive_strike", { target: s.id, note })}
          />
        </div>
      ))}
      {c.is_admin ? (
        <p>{t("isAdmin")}</p>
      ) : c.suspended ? (
        <button onClick={() => act("restore_customer", { target: c.id })}>
          {t("restore")}
        </button>
      ) : (
        <Ask
          label="suspend"
          hint="suspendCustomerHint"
          run={(note) => act("suspend_customer", { target: c.id, note })}
        />
      )}
    </article>
  );
}
function DealRow({ d, act }: { d: any; act: Act }) {
  const t = useTranslations(),
    moment = useMoment();
  return (
    <article className="shop">
      <div className="row">
        <img width={96} src={d.photo} alt="" />
        <div>
          <h2>{d.title}</h2>
          <p>
            {d.shop} · {pounds(d.price)} ·{" "}
            {d.stock === null ? t("offers") : t("left", { n: d.stock })}
          </p>
          <p>
            {t("endsAt", { time: moment(d.ends) })} ·{" "}
            {t("openBookings", { n: d.open })}
          </p>
        </div>
      </div>
      <p>
        {t("allergens")} · {d.allergens || "—"}
        {d.use_by && " · " + t("useBy") + " " + d.use_by}
      </p>
      {d.boosted > Date.now() ? (
        <p>
          {t("boostedUntil", { time: moment(Math.min(d.boosted, d.ends)) })}
        </p>
      ) : (
        <button onClick={() => act("boost", { target: d.id })}>
          {t("boostFree")}
        </button>
      )}
      <Ask
        label="removeDeal"
        hint="removeDealHint"
        option={d.open ? "cancelOpen" : undefined}
        run={(note, cancel) =>
          act("remove_deal", { target: d.id, note, cancel: !!d.open && cancel })
        }
      />
    </article>
  );
}
function ReportRow({ r, act }: { r: any; act: Act }) {
  const t = useTranslations(),
    moment = useMoment();
  return (
    <article className="shop">
      <div className="row">
        <h2>{t("why_" + r.reason)}</h2>
        {!!r.closed && <span className="badge">{t("reportClosed")}</span>}
      </div>
      <p>
        {r.shop}
        {r.title && " · " + r.title}
      </p>
      <p className="notice">“{r.words}”</p>
      <p>
        {r.email.startsWith("deleted-") ? t("accountDeleted") : r.email} ·{" "}
        {moment(r.created)}
      </p>
      {r.closed ? (
        <p>
          <strong>{t("ourAnswer")}</strong> {r.answer}
        </p>
      ) : (
        <div className="row">
          {!!r.live && (
            <Ask
              label="removeDeal"
              hint="removeDealHint"
              option={r.open ? "cancelOpen" : undefined}
              run={(note, cancel) =>
                act("remove_deal", {
                  target: r.deal,
                  note,
                  cancel: !!r.open && cancel,
                })
              }
            />
          )}
          {r.suspended ? (
            <p>{t("isSuspended")}</p>
          ) : (
            <Ask
              label="suspendShop"
              hint="suspendShopHint"
              run={(note) => act("suspend_shop", { target: r.business, note })}
            />
          )}
          <Ask
            label="closeReport"
            hint="closeReportHint"
            run={(note) => act("close_report", { target: r.id, note })}
          />
        </div>
      )}
    </article>
  );
}
function AppealRow({ s, act }: { s: any; act: Act }) {
  const t = useTranslations(),
    moment = useMoment();
  return (
    <article className="shop">
      <h2>{s.title}</h2>
      <p>
        {s.shop} · {t("st_" + s.status)} · {moment(s.created)}
      </p>
      <p>{s.email}</p>
      <p className="notice">“{s.appeal}”</p>
      <div className="row">
        <Ask
          label="waive"
          hint="waiveHint"
          run={(note) => act("waive_strike", { target: s.id, note })}
        />
        <Ask
          label="rejectAppeal"
          hint="rejectAppealHint"
          run={(note) => act("reject_appeal", { target: s.id, note })}
        />
      </div>
    </article>
  );
}
function ReviewRow({ r, act }: { r: any; act: Act }) {
  const t = useTranslations(),
    moment = useMoment();
  return (
    <article className="shop">
      <div className="row">
        <h2>{r.shop}</h2>
        {(!!r.hidden || !!r.reported) && (
          <span className="badge st_expired">
            {t(r.hidden ? "hiddenReview" : "reportedReview")}
          </span>
        )}
      </div>
      <p>
        {t("starCount", { n: r.stars })} · {moment(r.created)}
      </p>
      {r.words && <p>“{r.words}”</p>}
      {r.reply && (
        <p>
          <strong>{t("shopReply")}</strong> {r.reply}
        </p>
      )}
      {r.hidden ? (
        <button onClick={() => act("show_review", { target: r.id })}>
          {t("showReview")}
        </button>
      ) : (
        <div className="row">
          {!!r.reported && (
            <button onClick={() => act("keep_review", { target: r.id })}>
              {t("keepReview")}
            </button>
          )}
          <Ask
            label="hideReview"
            hint="hideReviewHint"
            run={(note) => act("hide_review", { target: r.id, note })}
          />
        </div>
      )}
    </article>
  );
}
function Rules({ s, act }: { s: any; act: Act }) {
  const t = useTranslations();
  return (
    <form
      className="shop"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        act(
          "save_settings",
          Object.fromEntries(
            [...form].map(([k, v]) => [
              k,
              k === "referral_reward" ? v : Number(v),
            ]),
          ),
        );
      }}
    >
      <p>{t("rulesHint")}</p>
      {(
        [
          ["max_open", 1, 20],
          ["strike_limit", 1, 20],
          ["strike_days", 1, 365],
          ["ban_days", 1, 365],
          ["reminder_minutes", 5, 60],
          ["referral_days", 1, 365],
        ] as const
      ).map(([k, min, max]) => (
        <label key={k}>
          {t("set_" + k)}
          <input
            name={k}
            type="number"
            required
            min={min}
            max={max}
            defaultValue={s[k]}
          />
        </label>
      ))}
      <label>
        {t("set_referral_reward")}
        <select name="referral_reward" defaultValue={s.referral_reward}>
          {["early", "slot", "pardon", "off"].map((k) => (
            <option key={k} value={k}>
              {t("reward_" + k)}
            </option>
          ))}
        </select>
      </label>
      <button className="primary">{t("save_changes")}</button>
    </form>
  );
}
function Log({ rows }: { rows: any[] }) {
  const t = useTranslations(),
    moment = useMoment();
  if (!rows.length) return <p>{t("noLog")}</p>;
  return (
    <ol className="log">
      {rows.map((r) => (
        <li key={r.id}>
          <strong>{t("log_" + r.action)}</strong>
          <span>{r.label}</span>
          {r.note && <span>“{r.note}”</span>}
          <small>
            {r.email} · {moment(r.created)}
          </small>
        </li>
      ))}
    </ol>
  );
}
