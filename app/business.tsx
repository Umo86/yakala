import { useState, useEffect, useRef } from "react";
import { useTranslations, useLocale } from "next-intl";
import {
  ArrowLeft,
  Store,
  RefreshCw,
  Plus,
  ClipboardCheck,
} from "lucide-react";
import { db } from "./account";
import { PaperLinks } from "./papers";
import { useOptions } from "./options";
import type { Start } from "./growth";
import { shopInvite } from "../lib/arrivals";
import {
  type Application,
  type Details,
  sample,
  thumbnail,
} from "../lib/business";
const demoKey = "yakala-applications-v2";
function samples(): Application[] {
  return JSON.parse(sessionStorage.getItem(demoKey) || "[]");
}
export default function Business({
  review,
  uid,
  admin,
  back,
  navigate,
  first = null,
}: {
  first?: Start | null;
  review: boolean;
  uid: string;
  admin: boolean;
  back: () => void;
  navigate: (r: string) => void;
}) {
  const t = useTranslations(),
    { category, isFood } = useOptions(),
    locale = useLocale();
  const [items, setItems] = useState<Application[]>([]),
    [edit, setEdit] = useState<Start | null>(first),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [filter, setFilter] = useState(review ? "pending" : "all");
  const allowed = !db || (!!uid && (!review || admin));
  async function load() {
    if (!allowed) return;
    setBusy(true);
    setError("");
    try {
      let rows: Application[];
      if (db) {
        const { data, error } = await db.rpc("applications", { review });
        if (error) throw error;
        rows = data as Application[];
      } else rows = samples();
      setItems(rows);
    } catch {
      setError("failed");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    load();
  }, [allowed, uid, review]);
  async function perform(action: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      setEdit(null);
      setMessage(success);
      await load();
    } catch (e: any) {
      setError(
        e.message === "duplicate" || e.code === "duplicate"
          ? "duplicate"
          : e.message === "submission_limit"
            ? "limit"
            : "failed",
      );
    } finally {
      setBusy(false);
    }
  }
  function submit(details: Details) {
    return perform(async () => {
      if (db) {
        const { error } = await db.rpc("apply_business", {
          details,
          claim: edit?.claim,
          from: shopInvite(),
        });
        if (error) throw error;
      } else {
        const rows = samples();
        if (
          rows.some(
            (r) =>
              r.name.toLowerCase() === details.name.toLowerCase() &&
              r.postcode === details.postcode &&
              r.status !== "rejected",
          )
        )
          throw { code: "duplicate" };
        sessionStorage.setItem(
          demoKey,
          JSON.stringify([
            {
              ...details,
              id: crypto.randomUUID(),
              submitted: new Date().toISOString(),
              status: "pending",
              applicant: "demo",
              reason: null,
            },
            ...rows,
          ]),
        );
      }
      setFilter("all");
    }, "sentReview");
  }
  function decide(id: string, verdict: "approved" | "rejected", note: string) {
    return perform(async () => {
      if (db) {
        const { error } = await db.rpc("review_business", {
          target: id,
          verdict,
          note,
        });
        if (error) throw error;
      } else {
        const rows = samples(),
          row = rows.find((x) => x.id === id && x.status === "pending");
        if (!row) throw Error();
        row.status = verdict;
        row.reason = verdict === "rejected" ? note : null;
        sessionStorage.setItem(demoKey, JSON.stringify(rows));
      }
    }, "reviewed");
  }
  const visible = items.filter((r) => filter === "all" || r.status === filter);
  function start(value: Start) {
    setEdit(value);
    setMessage("");
    setError("");
    window.scrollTo(0, 0);
  }
  return (
    <div className="business">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      {!allowed ? (
        <p>{t("failed")}</p>
      ) : (
        <>
          <div className="businessTitle">
            <h1>{t(review ? "queue" : edit ? "start" : "mine")}</h1>
            {!db && (
              <button
                className="link"
                onClick={() => navigate(review ? "apply" : "review")}
              >
                <ClipboardCheck />
                {t(review ? "mine" : "queue")}
              </button>
            )}
          </div>
          {!db && (
            <p className="notice">
              <strong>{t("demo")} · </strong>
              {t("demoOnly")}
            </p>
          )}
          {message && (
            <p role="status" className="notice">
              {t(message)}
            </p>
          )}
          {edit ? (
            <ShopForm
              initial={edit}
              submit={submit}
              busy={busy}
              cancel={() => {
                setEdit(null);
                setError("");
              }}
            />
          ) : (
            <>
              <div className="businessTitle">
                {review ? (
                  <select
                    aria-label={t("all")}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    {["pending", "approved", "rejected", "all"].map((k) => (
                      <option key={k} value={k}>
                        {t(k)} (
                        {
                          items.filter((i) => k === "all" || i.status === k)
                            .length
                        }
                        )
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => start({})}
                  >
                    <Plus />
                    {t("start")}
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => {
                    setMessage("");
                    load();
                  }}
                >
                  <RefreshCw />
                  {t("refresh")}
                </button>
              </div>
              {!visible.length && !error && (
                <article className="empty">
                  <Store size={32} />
                  <h2>{t(busy ? "busy" : "nothing")}</h2>
                  {!review && <p>{t("explain")}</p>}
                </article>
              )}
              {visible.map((row) => (
                <article key={row.id + row.status} className="shop">
                  <div className="row">
                    {row.logo &&
                    /^(data:image\/webp;base64,|\/api\/photo\/)/.test(
                      row.logo,
                    ) ? (
                      <img width="60" height="60" alt="" src={row.logo} />
                    ) : (
                      <Store />
                    )}
                    <div>
                      <h2>{row.name}</h2>
                      <p>
                        {category(row.category)} ·{" "}
                        {new Date(row.submitted).toLocaleDateString(
                          locale === "tr" ? "tr-TR" : "en-GB",
                        )}
                      </p>
                    </div>
                    <span className={"badge " + row.status}>
                      {t(row.status)}
                    </span>
                  </div>
                  <p>
                    {row.address}, {row.postcode}
                  </p>
                  <p>{row.hours}</p>
                  <p>{row.phone}</p>
                  {review && isFood(row.category) && (
                    <p>
                      {t(row.registered ? "registeredYes" : "registeredNo")}
                    </p>
                  )}
                  {review && row.claim && (
                    <p className="notice">
                      {row.known_phone
                        ? t("claimCheck", { phone: row.known_phone })
                        : t("claimCheckNone")}
                    </p>
                  )}
                  {row.main_shop && (
                    <p className="notice">
                      {t("branchOf", { shop: row.main_shop })}
                    </p>
                  )}
                  {review && row.inviter && (
                    <p>{t("invitedByShop", { shop: row.inviter })}</p>
                  )}
                  {row.reason && (
                    <p className="notice">
                      <strong>{t("reason")} · </strong>
                      {row.reason}
                    </p>
                  )}
                  {!review && row.status === "approved" && (
                    <button className="link" onClick={() => navigate("post")}>
                      {t("manage")}
                    </button>
                  )}
                  {!review && row.status === "rejected" && !row.main_shop && (
                    <button className="link" onClick={() => start(row)}>
                      {t("again")}
                    </button>
                  )}
                  {review &&
                    row.status === "pending" &&
                    (db && (!row.applicant || row.applicant === uid) ? (
                      <p>{t("self")}</p>
                    ) : (
                      <Decision
                        busy={busy}
                        decide={(v, n) => decide(row.id, v, n)}
                      />
                    ))}
                </article>
              ))}
            </>
          )}
          {error && <p role="alert">{t(error)}</p>}
        </>
      )}
    </div>
  );
}
function Decision({
  busy,
  decide,
}: {
  busy: boolean;
  decide: (v: "approved" | "rejected", n: string) => void;
}) {
  const t = useTranslations(),
    [choice, set] = useState<"approved" | "rejected" | null>(null),
    [note, N] = useState("");
  return choice ? (
    <div className="decision">
      {choice === "rejected" ? (
        <label>
          {t("reason")}
          <textarea
            maxLength={500}
            value={note}
            onChange={(e) => N(e.target.value)}
          />
          <p>{t("reviewNote")}</p>
        </label>
      ) : (
        <p>{t("ownerGrant")}</p>
      )}
      <div className="row">
        <button
          className={choice === "approved" ? "primary" : "danger"}
          disabled={busy || (choice === "rejected" && note.trim().length < 3)}
          onClick={() => decide(choice, note.trim())}
        >
          {t(choice === "approved" ? "confirmApproval" : "reject")}
        </button>
        <button onClick={() => set(null)} disabled={busy}>
          {t("cancel")}
        </button>
      </div>
    </div>
  ) : (
    <div className="row">
      <button className="primary" onClick={() => set("approved")}>
        {t("approve")}
      </button>
      <button className="danger" onClick={() => set("rejected")}>
        {t("reject")}
      </button>
    </div>
  );
}
function ShopForm({
  initial,
  submit,
  busy,
  cancel,
}: {
  initial: Partial<Details>;
  submit: (d: Details) => void;
  busy: boolean;
  cancel: () => void;
}) {
  const t = useTranslations(),
    { category: label, isFood, pick, cost } = useOptions(),
    [fields, set] = useState(initial),
    [reading, read] = useState(false),
    [err, fail] = useState(""),
    file = useRef<HTMLInputElement>(null);
  function save(e: React.FormEvent) {
    e.preventDefault();
    const {
      name = "",
      address = "",
      category = "food",
      postcode = "",
      phone = "",
      hours = "",
      logo = null,
    } = fields;
    const values = {
      name: name.trim(),
      address: address.trim(),
      category,
      postcode: postcode
        .toUpperCase()
        .replace(/\s/g, "")
        .replace(/(.{3})$/, " $1"),
      phone: phone.replace(/[\s()-]/g, ""),
      hours: hours.trim(),
      logo,
      registered: isFood(category) && !!fields.registered,
    };
    if (
      values.name.length < 2 ||
      values.address.length < 5 ||
      values.hours.length < 3 ||
      !/^([+]44|0)\d{9,10}$/.test(values.phone) ||
      !/^([A-Z]{1,2}\d[A-Z0-9]?) \d[A-Z]{2}$/.test(values.postcode)
    ) {
      fail("badForm");
      return;
    }
    fail("");
    submit(values);
  }
  return (
    <form className="shop" onSubmit={save}>
      <p>{t("intro", cost())}</p>
      <strong>
        {t("trial", cost())} · {t("commission")}
      </strong>
      {!db && (
        <button
          type="button"
          className="link"
          onClick={() => {
            set(sample);
            fail("");
            if (file.current) file.current.value = "";
          }}
        >
          {t("fill")}
        </button>
      )}
      <fieldset disabled={busy || reading}>
        {(
          ["name", "category", "phone", "address", "postcode", "hours"] as const
        ).map((k) => (
          <label key={k}>
            {t(k)}
            {k === "category" ? (
              <select
                value={fields.category || "food"}
                onChange={(e) => set({ ...fields, category: e.target.value })}
              >
                {pick(fields.category).map((c) => (
                  <option key={c} value={c}>
                    {label(c)}
                  </option>
                ))}
              </select>
            ) : k === "hours" ? (
              <textarea
                required
                placeholder={t("hoursHint")}
                maxLength={350}
                value={fields.hours || ""}
                onChange={(e) => set({ ...fields, hours: e.target.value })}
              />
            ) : (
              <input
                required
                type={k === "phone" ? "tel" : "text"}
                maxLength={
                  { name: 90, address: 180, phone: 24, postcode: 10 }[k]
                }
                value={fields[k] || ""}
                onChange={(e) => set({ ...fields, [k]: e.target.value })}
              />
            )}
          </label>
        ))}
        <label>
          {t("logo")}
          <input
            type="file"
            ref={file}
            accept="image/png,image/webp,image/jpeg"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              read(true);
              fail("");
              try {
                const logo = await thumbnail(f);
                set((prev) => ({ ...prev, logo }));
              } catch {
                fail("imageError");
                if (file.current) file.current.value = "";
              } finally {
                read(false);
              }
            }}
          />
        </label>
        <p>{t("imageHint")}</p>
        {fields.logo && (
          <div className="row">
            <img src={fields.logo} width={72} alt={t("logo")} />
            <button
              type="button"
              onClick={() => {
                set({ ...fields, logo: null });
                if (file.current) file.current.value = "";
              }}
            >
              {t("dropLogo")}
            </button>
          </div>
        )}
        {isFood(fields.category || "food") && (
          <>
            <label className="switch">
              <input
                type="checkbox"
                required
                checked={!!fields.registered}
                onChange={(e) =>
                  set({ ...fields, registered: e.target.checked })
                }
              />
              {t("registered")}
            </label>
            <p>
              {t("registerHint")}{" "}
              <a
                className="link"
                href="https://www.gov.uk/food-business-registration"
                target="_blank"
                rel="noreferrer"
              >
                {t("registerHow")}
              </a>
            </p>
          </>
        )}
        <p>{t("applyTerms")}</p>
        <PaperLinks apart />
        {err && <p role="alert">{t(err)}</p>}
        <div className="row">
          <button className="primary">
            {t(busy || reading ? "busy" : "submit")}
          </button>
          <button type="button" onClick={cancel}>
            {t("cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
