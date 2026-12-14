import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Gift, ScanLine, X } from "lucide-react";
import { db, problem } from "./account";
import { watch } from "../lib/camera";
import {
  Countdown,
  pounds,
  useMoment,
  useServerClock,
  type Booking,
} from "./reservations";

/** Where shop staff check codes and hand over orders. */
export default function Counter({
  shop,
  changed,
}: {
  shop: string;
  changed: () => void;
}) {
  const t = useTranslations(),
    moment = useMoment();
  const [list, setList] = useState<{ offset: number; rows: Booking[] }>(),
    [current, setCurrent] = useState<Booking | null>(null),
    [reward, setReward] = useState<{
      id: string;
      words: string;
      used: boolean;
    } | null>(null),
    [camera, setCamera] = useState(false),
    [code, setCode] = useState(""),
    [sure, setSure] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const { data } = await db!.rpc("shop_reservations", { shop });
    if (data) setList({ rows: data.rows, offset: data.now - Date.now() });
  }, [shop]);
  useEffect(() => {
    load();
    const timer = setInterval(() => document.hidden || load(), 15000);
    return () => clearInterval(timer);
  }, [load]);
  const now = useServerClock(list?.offset);
  useEffect(() => {
    if (current) panel.current?.scrollIntoView({ block: "center" });
  }, [current?.id]);
  function show(row: Booking | null) {
    setCurrent(row);
    setReward(null);
    setSure("");
    setError("");
    setDone("");
  }
  async function check(payload: string) {
    setCamera(false);
    setBusy(true);
    show(null);
    const { data, error } = await db!.rpc("scan", { shop, payload });
    if (data) {
      if (data.reward) setReward(data.reward);
      else setCurrent(data.row);
      setCode("");
    } else setError(problem(error));
    setBusy(false);
  }
  async function settle(action: string) {
    if (action !== "collect" && sure !== action) return setSure(action);
    setBusy(true);
    const { error } = await db!.rpc(action, { target: current!.id });
    show(null);
    if (error) setError(problem(error));
    else setDone("done_" + action);
    await load();
    changed();
    setBusy(false);
  }
  const open = list?.rows.filter((r) => r.status === "reserved") || [],
    past = list?.rows.filter((r) => r.status !== "reserved").slice(0, 20) || [];
  return (
    <section className="shop counter">
      <h2>{t("collections")}</h2>
      {camera ? (
        <Camera
          found={check}
          close={() => setCamera(false)}
          fail={() => {
            setCamera(false);
            setError("noCamera");
          }}
        />
      ) : (
        <button
          className="primary scanButton"
          disabled={busy}
          onClick={() => {
            show(null);
            setCamera(true);
          }}
        >
          <ScanLine />
          {t("scan")}
        </button>
      )}
      <form
        className="row codeForm"
        onSubmit={(e) => {
          e.preventDefault();
          check(code);
        }}
      >
        <input
          aria-label={t("typeCode")}
          placeholder={t("typeCode")}
          value={code}
          required
          maxLength={9}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <button disabled={busy}>{t("checkCode")}</button>
      </form>
      {error && <p role="alert">{t(error)}</p>}
      {done && (
        <p role="status" className="notice">
          {t(done)}
        </p>
      )}
      {reward && (
        <div className="handover">
          <p className="row">
            <Gift />
            {t("stampRewardFor")}
          </p>
          <h2>{reward.words}</h2>
          {reward.used ? (
            <p>{t("reward_used")}</p>
          ) : (
            <button
              className="primary wideAction"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const { error } = await db!.rpc("use_reward", {
                  target: reward.id,
                });
                show(null);
                if (error) setError(problem(error));
                else setDone("done_reward");
                setBusy(false);
              }}
            >
              {t("giveReward")}
            </button>
          )}
          <button onClick={() => show(null)}>{t("close")}</button>
        </div>
      )}
      {current && (
        <div className="handover" ref={panel}>
          <span className={"badge st_" + current.status}>
            {t("st_" + current.status)}
          </span>
          <h2>
            {current.quantity} × {current.title}
          </h2>
          {current.status === "reserved" ? (
            <>
              <p className="total">
                {t("takePayment")}{" "}
                <strong>{pounds(current.price * current.quantity)}</strong>
              </p>
              <Countdown
                starts={current.starts}
                expires={current.expires}
                now={now}
              />
              <button
                className="primary wideAction"
                disabled={busy}
                onClick={() => settle("collect")}
              >
                {t("markCollected")}
              </button>
              <div className="row">
                {now >= current.starts && (
                  <button
                    className={sure === "no_show" ? "danger" : ""}
                    disabled={busy}
                    onClick={() => settle("no_show")}
                  >
                    {t(sure === "no_show" ? "sureNoShow" : "noShow")}
                  </button>
                )}
                <button
                  className={sure === "shop_cancel" ? "danger" : ""}
                  disabled={busy}
                  onClick={() => settle("shop_cancel")}
                >
                  {t(
                    sure === "shop_cancel" ? "sureShopCancel" : "cancelBooking",
                  )}
                </button>
              </div>
            </>
          ) : (
            <p>{t("notOpen")}</p>
          )}
          <button onClick={() => show(null)}>{t("close")}</button>
        </div>
      )}
      <h3>
        {t("waiting")} ({open.length})
      </h3>
      {!open.length && <p>{t("noWaiting")}</p>}
      {open.map((r) => (
        <button className="orderRow" key={r.id} onClick={() => show(r)}>
          <strong>{r.code}</strong>
          <span>
            {r.quantity} × {r.title}
          </span>
          <span>{t("collectBy", { time: moment(r.expires) })}</span>
        </button>
      ))}
      {past.length > 0 && (
        <details>
          <summary>{t("recent")}</summary>
          {past.map((r) => (
            <div className="orderRow" key={r.id}>
              <strong>{r.code}</strong>
              <span>
                {r.quantity} × {r.title}
              </span>
              <span className={"badge st_" + r.status}>
                {t("st_" + r.status)}
              </span>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
function Camera({
  found,
  close,
  fail,
}: {
  found: (text: string) => void;
  close: () => void;
  fail: () => void;
}) {
  const t = useTranslations(),
    video = useRef<HTMLVideoElement>(null),
    actions = useRef({ found, fail });
  actions.current = { found, fail };
  useEffect(() => {
    let stop: (() => void) | undefined,
      gone = false;
    watch(video.current!, (text) => gone || actions.current.found(text))
      .then((end) => (gone ? end() : (stop = end)))
      .catch(() => gone || actions.current.fail());
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  return (
    <div className="scanner">
      <video ref={video} playsInline muted aria-label={t("pointCamera")} />
      <p>{t("pointCamera")}</p>
      <button onClick={close}>
        <X />
        {t("close")}
      </button>
    </div>
  );
}
