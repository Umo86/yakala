import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ChartNoAxesColumn,
  Download,
  LayoutTemplate,
  Settings2,
  Users,
} from "lucide-react";
import { db, problem } from "./account";
import { pounds } from "./reservations";
import { features } from "../lib/features";
import { useOptions } from "./options";
import { StampRule } from "./perks";
import { Nudge } from "./growth";
import { london, Shop } from "../lib/market";

/** Owners choose which extras they want. Everything else stays out of the way. */
export function Features({
  shop,
  change,
}: {
  shop: Shop;
  change: (s: Partial<Shop>) => void;
}) {
  const t = useTranslations(),
    [error, setError] = useState("");
  const rows = [
    {
      key: "tellFollowers",
      hint: "tellHint",
      on: !!shop.tell,
      set: async (on: boolean) => {
        const { error } = await db!.rpc("tell_followers", {
          shop: shop.id,
          on,
        });
        if (!error) change({ tell: on });
        return error;
      },
    },
    ...features.map((name) => ({
      key: "f_" + name,
      hint: "f_" + name + "_hint",
      on: !!shop.features?.includes(name),
      set: async (on: boolean) => {
        const { data, error } = await db!.rpc("set_feature", {
          shop: shop.id,
          name,
          on,
        });
        if (!error) change({ features: data });
        return error;
      },
    })),
  ];
  return (
    <details className="profileEditor">
      <summary>
        <Settings2 />
        {t("features")}
      </summary>
      <div className="shop">
        {rows.map((r) => (
          <div className="feature" key={r.key}>
            <label className="switch">
              <input
                type="checkbox"
                checked={r.on}
                onChange={async (e) => {
                  const error = await r.set(e.target.checked);
                  setError(error ? problem(error) : "");
                }}
              />
              {t(r.key)}
            </label>
            <p>{t(r.hint)}</p>
            {r.key === "f_stamps" && r.on && (
              <StampRule shop={shop} change={change} />
            )}
          </div>
        ))}
        <Nudge shop={shop} change={change} />
        <p>{t("followerCount", { n: shop.followers || 0 })}</p>
        {error && <p role="alert">{t(error)}</p>}
      </div>
    </details>
  );
}

/** Saved deals that can be posted again in one tap. */
export function Templates({
  shop,
  count,
  posted,
  adapt,
}: {
  shop: Shop;
  count: number;
  posted: () => Promise<void>;
  adapt: (template: any) => void;
}) {
  const { isFood } = useOptions();
  const t = useTranslations(),
    [rows, setRows] = useState<any[]>([]),
    [busy, setBusy] = useState(""),
    [sure, setSure] = useState(""),
    [asking, setAsking] = useState(""),
    [agreed, setAgreed] = useState(false),
    [note, setNote] = useState("");
  const load = useCallback(async () => {
    const { data } = await db!.rpc("shop_templates", { shop: shop.id });
    if (data) setRows(data);
  }, [shop.id]);
  useEffect(() => {
    load();
  }, [load, count]);
  async function act(action: string, target: string) {
    setBusy(target);
    const { error } = await db!.rpc(action, {
      shop: shop.id,
      target,
      confirmed: agreed,
    });
    setNote(error ? problem(error) : action + "_ok");
    setAsking("");
    setAgreed(false);
    if (action === "post_template") await posted();
    else await load();
    setBusy("");
  }
  return (
    <section className="shop templates">
      <h2 className="row">
        <LayoutTemplate />
        {t("templates")}
      </h2>
      {!rows.length && <p>{t("noTemplates")}</p>}
      {note && <p role="status">{t(note)}</p>}
      {rows.map((r) => {
        const post = r.dated ? "setDates" : "repost",
          drop = sure === r.id ? "sureDelete" : "delete";
        return (
          <div className="pastRow" key={r.id}>
            <img src={r.photo} alt="" />
            <div>
              <strong>{r.title}</strong>
              <p>
                {pounds(r.price)}
                {r.stock !== null && " · " + t("left", { n: r.stock })}
              </p>
            </div>
            {asking === r.id && (
              <label className="switch">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                {t("confirmDate")}
              </label>
            )}
            <div className="row">
              <button
                className="primary"
                disabled={
                  !!busy ||
                  shop.enabled === false ||
                  (asking === r.id && !agreed)
                }
                aria-label={t(post) + ": " + r.title}
                onClick={() => {
                  if (r.dated) adapt(r);
                  else if (isFood(r.category) && asking !== r.id) {
                    setAgreed(false);
                    setAsking(r.id);
                  } else act("post_template", r.id);
                }}
              >
                {t(busy === r.id ? "busy" : post)}
              </button>
              <button
                disabled={!!busy}
                aria-label={t(drop) + ": " + r.title}
                onClick={() =>
                  sure === r.id ? act("drop_template", r.id) : setSure(r.id)
                }
              >
                {t(drop)}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** A spreadsheet would run a cell that starts with one of these as a formula. */
const cell = (value: string | number) => {
  const text = String(value);
  return (
    '"' +
    (/^[=+\-@\t\r]/.test(text) ? "'" : "") +
    text.replace(/"/g, '""') +
    '"'
  );
};
const columns = [
  "reserved",
  "finished",
  "title",
  "quantity",
  "each",
  "total",
  "status",
];
export function Sales({ shop }: { shop: Shop }) {
  const t = useTranslations(),
    [open, setOpen] = useState(false),
    [days, setDays] = useState(30),
    [s, setData] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    setData(null);
    setError("");
    db!.rpc("shop_stats", { shop: shop.id, days }).then(({ data, error }) => {
      if (!live) return;
      if (error) setError(problem(error));
      else setData(data);
    });
    return () => {
      live = false;
    };
  }, [open, days, shop.id]);
  async function save() {
    const { data, error } = await db!.rpc("shop_export", {
      shop: shop.id,
      days,
    });
    if (error) return setError(problem(error));
    const time = (ms: number) => london(new Date(ms)).replace("T", " ");
    const rows = [
      columns.map((k) => t("csv_" + k)),
      ...data.map((r: any) => [
        time(r.created),
        r.settled ? time(r.settled) : "",
        r.title,
        r.quantity,
        (r.price / 100).toFixed(2),
        ((r.price * r.quantity) / 100).toFixed(2),
        t("st_" + r.status),
      ]),
    ];
    // The first character tells Excel that the file contains Turkish letters.
    const text = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = "yakala-" + london().slice(0, 10) + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  const top = s ? Math.max(1, ...s.hours) : 1;
  return (
    <details
      className="profileEditor"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <ChartNoAxesColumn />
        {t("sales")}
      </summary>
      <div className="shop">
        <div className="row">
          {[7, 30, 90].map((n) => (
            <button
              key={n}
              className="period"
              aria-pressed={days === n}
              onClick={() => setDays(n)}
            >
              {t("lastDays", { n })}
            </button>
          ))}
        </div>
        {error && <p role="alert">{t(error)}</p>}
        {!s && !error && <p role="status">{t("busy")}</p>}
        {s && (
          <>
            <dl className="figures">
              {[
                ["soldItems", s.items],
                ["takings", pounds(s.revenue)],
                ["newCustomers", s.fresh],
                ["regulars", s.regulars],
                ["st_missed", s.missed],
                ["followersLabel", shop.followers || 0],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{t(k as string)}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p>{t("takingsHint")}</p>
            {s.best.length > 0 && (
              <>
                <h3>{t("bestDeals")}</h3>
                <ol className="best">
                  {s.best.map((b: any) => (
                    <li key={b.title}>
                      <span>{b.title}</span>
                      <span>
                        {t("soldCount", { n: b.items })} · {pounds(b.revenue)}
                      </span>
                    </li>
                  ))}
                </ol>
                <h3>{t("busyTimes")}</h3>
                <div className="hours">
                  {s.hours.map((n: number, h: number) => (
                    <div
                      key={h}
                      role="img"
                      aria-label={
                        String(h).padStart(2, "0") +
                        ":00, " +
                        t("collectionCount", { n })
                      }
                      title={t("collectionCount", { n })}
                    >
                      <i style={{ height: (100 * n) / top + "%" }} />
                      {h % 6 === 0 && <span>{String(h).padStart(2, "0")}</span>}
                    </div>
                  ))}
                </div>
              </>
            )}
            <button className="wide" onClick={save}>
              <Download />
              {t("exportCsv")}
            </button>
          </>
        )}
      </div>
    </details>
  );
}

export function Staff({ shop }: { shop: Shop }) {
  const t = useTranslations(),
    [open, setOpen] = useState(false),
    [data, setData] = useState<{ staff: any[]; invites: any[] } | null>(null),
    [email, setEmail] = useState(""),
    [sure, setSure] = useState(""),
    [note, setNote] = useState(""),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await db!.rpc("shop_staff", { shop: shop.id });
    if (error) setError(problem(error));
    else setData(data);
  }, [shop.id]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  async function act(action: string, body: object) {
    setNote("");
    const { error } = await db!.rpc(action, { shop: shop.id, ...body });
    setSure("");
    await load();
    setError(error ? problem(error) : "");
    if (!error && action === "invite_staff") {
      setNote(email.trim());
      setEmail("");
    }
  }
  return (
    <details
      className="profileEditor"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <Users />
        {t("staffTitle")}
      </summary>
      <div className="shop">
        <p>{t("staffHint")}</p>
        {data?.staff.map((p) => {
          const word = sure === p.id ? "sureRemove" : "removeStaff";
          return (
            <div className="row person" key={p.id}>
              <span>{p.email}</span>
              <span className="badge">{t(p.role)}</span>
              {p.role === "staff" && (
                <button
                  aria-label={t(word) + ": " + p.email}
                  onClick={() =>
                    sure === p.id
                      ? act("drop_staff", { target: p.id })
                      : setSure(p.id)
                  }
                >
                  {t(word)}
                </button>
              )}
            </div>
          );
        })}
        {data?.invites.map((p) => (
          <div className="row person" key={p.id}>
            <span>{p.email}</span>
            <span className="badge pending">{t("invited")}</span>
            <button
              aria-label={t("withdraw") + ": " + p.email}
              onClick={() => act("drop_invite", { target: p.id })}
            >
              {t("withdraw")}
            </button>
          </div>
        ))}
        <form
          className="row codeForm"
          onSubmit={(e) => {
            e.preventDefault();
            act("invite_staff", { email });
          }}
        >
          <input
            type="email"
            required
            maxLength={254}
            aria-label={t("staffEmail")}
            placeholder={t("staffEmail")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="primary">{t("invite")}</button>
        </form>
        {note && <p role="status">{t("inviteSent", { email: note })}</p>}
        {error && <p role="alert">{t(error)}</p>}
      </div>
    </details>
  );
}

export function Invitations({
  invites,
  done,
}: {
  invites: { id: string; shop: string }[];
  done: () => void;
}) {
  const t = useTranslations(),
    [error, setError] = useState("");
  async function answer(target: string, on: boolean) {
    const { error } = await db!.rpc("answer_invite", { target, on });
    setError(error ? problem(error) : "");
    done();
  }
  return (
    <>
      {invites.map((i) => (
        <div className="notice invitation" key={i.id}>
          <p>{t("inviteAsk", { shop: i.shop })}</p>
          <div className="row">
            <button className="primary" onClick={() => answer(i.id, true)}>
              {t("accept")}
            </button>
            <button onClick={() => answer(i.id, false)}>{t("decline")}</button>
          </div>
        </div>
      ))}
      {error && <p role="alert">{t(error)}</p>}
    </>
  );
}
