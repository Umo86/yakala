import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  Download,
  Gift,
  MessageSquare,
  PiggyBank,
  Share2,
  Stamp,
  Users,
} from "lucide-react";
import QRCode from "qrcode";
import { ShareBadge } from "./daily";
import { db, problem } from "./account";
import { pounds, useMoment } from "./reservations";
import { london, type Shop } from "../lib/market";
import { turnOff } from "../lib/push";
import { Stars } from "./reviews";

/** Where the shop reads, answers and reports reviews. */
export function ReviewDesk({ shop }: { shop: Shop }) {
  const t = useTranslations(),
    moment = useMoment(),
    [open, setOpen] = useState(false),
    [rows, setRows] = useState<any[] | null>(null),
    [answering, setAnswering] = useState(0),
    [reply, setReply] = useState(""),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await db!.rpc("shop_reviews", { shop: shop.id });
    if (error) setError(problem(error));
    else setRows(data);
  }, [shop.id]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  async function act(action: string, body: object) {
    const { error } = await db!.rpc(action, { shop: shop.id, ...body });
    setAnswering(0);
    await load();
    setError(error ? problem(error) : "");
  }
  return (
    <details
      className="profileEditor"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <MessageSquare />
        {t("reviews")}
      </summary>
      <div className="shop reviews">
        <p>{t("reviewDeskHint")}</p>
        {error && <p role="alert">{t(error)}</p>}
        {!rows && !error && <p role="status">{t("busy")}</p>}
        {rows?.length === 0 && <p>{t("noReviews")}</p>}
        {rows?.map((r) => (
          <article key={r.id}>
            <div className="row">
              <Stars n={r.stars} />
              <small>
                {r.title} · {moment(r.created)}
              </small>
            </div>
            {r.words && <p>{r.words}</p>}
            {!!r.hidden && <p className="badge">{t("hiddenByYakala")}</p>}
            {r.reply && answering !== r.id && (
              <p className="reply">
                <strong>{t("shopReply")}</strong> {r.reply}
              </p>
            )}
            {answering === r.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act("reply_review", { target: r.id, reply });
                }}
              >
                <label>
                  {t("yourReply")}
                  <textarea
                    maxLength={500}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                </label>
                <div className="row">
                  <button className="primary">{t("save_changes")}</button>
                  <button type="button" onClick={() => setAnswering(0)}>
                    {t("cancel")}
                  </button>
                </div>
              </form>
            ) : (
              !r.hidden && (
                <div className="row">
                  {shop.role === "owner" && (
                    <button
                      onClick={() => {
                        setReply(r.reply);
                        setAnswering(r.id);
                      }}
                    >
                      {t(r.reply ? "changeReply" : "replyTo")}
                    </button>
                  )}
                  <button
                    disabled={!!r.reported}
                    onClick={() => act("report_review", { target: r.id })}
                  >
                    {t(r.reported ? "reportedReview" : "reportReview")}
                  </button>
                </div>
              )
            )}
          </article>
        ))}
      </div>
    </details>
  );
}

/** The owner's stamp card rule, shown under its switch in Optional features. */
export function StampRule({
  shop,
  change,
}: {
  shop: Shop;
  change: (s: Partial<Shop>) => void;
}) {
  const t = useTranslations(),
    [note, setNote] = useState("");
  return (
    <form
      className="extra"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const rule = {
          goal: Number(form.get("goal")),
          reward: String(form.get("reward")).trim(),
        };
        const { error } = await db!.rpc("set_stamps", {
          shop: shop.id,
          ...rule,
        });
        setNote(error ? problem(error) : "saved_ok");
        if (!error) change({ rule });
      }}
    >
      {!shop.rule?.goal && <p>{t("stampsUnset")}</p>}
      <label>
        {t("stampGoal")}
        <input
          name="goal"
          type="number"
          min={2}
          max={20}
          required
          defaultValue={shop.rule?.goal || 5}
        />
      </label>
      <label>
        {t("stampReward")}
        <input
          name="reward"
          required
          minLength={3}
          maxLength={80}
          placeholder={t("stampExample")}
          defaultValue={shop.rule?.reward}
        />
      </label>
      <button className="primary">{t("save_changes")}</button>
      {note && <p role="status">{t(note)}</p>}
    </form>
  );
}

function Reward({ r }: { r: any }) {
  const t = useTranslations(),
    [qr, setQr] = useState(""),
    [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) QRCode.toDataURL(r.token, { width: 440, margin: 2 }).then(setQr);
  }, [open, r.token]);
  return (
    <article className="shop reward">
      <h3>{r.words}</h3>
      <p>{r.shop}</p>
      {open ? (
        <div className="ticketCode">
          {qr && <img src={qr} alt={t("rewardQr")} width={200} height={200} />}
          <p>{t("codeLabel")}</p>
          <strong className="shortCode">
            {r.code.slice(0, 3)} {r.code.slice(3)}
          </strong>
        </div>
      ) : (
        <button className="primary" onClick={() => setOpen(true)}>
          <Gift />
          {t("useReward")}
        </button>
      )}
    </article>
  );
}
export function Perks({ back }: { back: () => void }) {
  const t = useTranslations(),
    locale = useLocale(),
    moment = useMoment(),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [note, setNote] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await db!.rpc("my_perks");
    if (error) setError(problem(error));
    else {
      setData(data);
      setError("");
    }
  }, []);
  useEffect(() => {
    load();
    // A reward disappears from this screen soon after the shop scans it.
    const timer = setInterval(() => document.hidden || load(), 15000);
    return () => clearInterval(timer);
  }, [load]);
  const link = data ? location.origin + "/?ref=" + data.refer.code : "";
  async function share() {
    const text = t("shareText");
    if (navigator.share)
      return navigator
        .share({ title: "Yakala", text, url: link })
        .catch(() => {});
    try {
      await navigator.clipboard.writeText(link);
      setNote("copied");
    } catch {
      setNote("failed");
    }
  }
  return (
    <div className="business perks">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      <h1>{t("perks")}</h1>
      {error && <p role="alert">{t(error)}</p>}
      {!data && !error && <p role="status">{t("busy")}</p>}
      {data && (
        <>
          <section className="shop">
            <h2 className="row">
              <PiggyBank />
              {t("saved_title")}
            </h2>
            <dl className="figures">
              <div>
                <dt>{t("savedMoney")}</dt>
                <dd>{pounds(data.saved.pence)}</dd>
              </div>
              <div>
                <dt>{t("savedFood")}</dt>
                <dd>
                  {(data.saved.grams / 1000).toLocaleString(locale, {
                    maximumFractionDigits: 1,
                  })}{" "}
                  kg
                </dd>
              </div>
              <div>
                <dt>{t("savedPickups")}</dt>
                <dd>{data.saved.pickups}</dd>
              </div>
            </dl>
            <p>{t("savedHint")}</p>
            {data.saved.grams >= 100 && <ShareBadge grams={data.saved.grams} />}
          </section>
          {data.rewards.length > 0 && (
            <>
              <h2>{t("rewards")}</h2>
              {data.rewards.map((r: any) => (
                <Reward key={r.id} r={r} />
              ))}
            </>
          )}
          <section className="shop">
            <h2 className="row">
              <Stamp />
              {t("cards")}
            </h2>
            {!data.cards.length && <p>{t("noCards")}</p>}
            {data.cards.map((c: any) => (
              <div className="stampCard" key={c.id}>
                <a href={"#shop/" + c.id}>{c.shop}</a>
                <p>
                  {t("stampsOf", { n: c.stamps, goal: c.goal })} · {c.reward}
                </p>
                <div className="dots" aria-hidden="true">
                  {Array.from({ length: c.goal }, (_, i) => (
                    <i key={i} className={i < c.stamps ? "on" : ""} />
                  ))}
                </div>
              </div>
            ))}
          </section>
          {data.refer.reward !== "off" && (
            <section className="shop">
              <h2 className="row">
                <Users />
                {t("refer")}
              </h2>
              <p>
                {t("refer_" + data.refer.reward, {
                  days: data.refer.days,
                  n: data.refer.max_open + 1,
                })}
              </p>
              <button className="primary" onClick={share}>
                <Share2 />
                {t("shareLink")}
              </button>
              {note && <p role="status">{t(note)}</p>}
              <p className="refLink">{link}</p>
              <p>
                {t("friends", {
                  joined: data.refer.joined,
                  collected: data.refer.collected,
                })}
              </p>
            </section>
          )}
          {data.refer.early_until > Date.now() && (
            <p className="notice">
              {t("earlyUntil", { date: moment(data.refer.early_until) })}
            </p>
          )}
          {data.refer.extra_until > Date.now() && (
            <p className="notice">
              {t("extraUntil", {
                n: data.refer.max_open + 1,
                date: moment(data.refer.extra_until),
              })}
            </p>
          )}
          {data.refer.pardons > 0 && (
            <p className="notice">
              {t("pardonsLeft", { n: data.refer.pardons })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Download a copy of everything, or leave Yakala for good. */
export function Privacy({
  email,
  owner,
  back,
  gone,
}: {
  email: string;
  owner: boolean;
  back: () => void;
  gone: () => Promise<void>;
}) {
  const t = useTranslations(),
    [sure, setSure] = useState(false),
    [agree, setAgree] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function download() {
    setBusy(true);
    const { data, error } = await db!.rpc("my_data");
    setBusy(false);
    setError(error ? problem(error) : "");
    if (error) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    a.download = "yakala-my-data-" + london().slice(0, 10) + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function leave() {
    setBusy(true);
    const { error } = await db!.rpc("delete_account", { sure: true });
    setBusy(false);
    if (error) return setError(problem(error));
    await turnOff().catch(() => {});
    await gone();
  }
  return (
    <div className="business perks">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      <h1>{t("yourData")}</h1>
      <p>{email}</p>
      {error && <p role="alert">{t(error)}</p>}
      <section className="shop">
        <h2>{t("getData")}</h2>
        <p>{t("getDataHint")}</p>
        <button disabled={busy} className="primary" onClick={download}>
          <Download />
          {t("downloadData")}
        </button>
      </section>
      <section className="shop">
        <h2>{t("deleteAccount")}</h2>
        <p>{t("deleteHint")}</p>
        {owner && <p className="notice">{t("deleteOwner")}</p>}
        {sure ? (
          <>
            <label className="switch">
              <input
                type="checkbox"
                checked={agree}
                onChange={(e) => setAgree(e.target.checked)}
              />
              {t("deleteAgree")}
            </label>
            <div className="row">
              <button
                className="danger"
                disabled={!agree || busy}
                onClick={leave}
              >
                {t(busy ? "busy" : "deleteForever")}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setSure(false);
                  setAgree(false);
                }}
              >
                {t("keepAccount")}
              </button>
            </div>
          </>
        ) : (
          <button className="danger" onClick={() => setSure(true)}>
            {t("deleteAccount")}
          </button>
        )}
      </section>
    </div>
  );
}
