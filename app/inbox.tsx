import { useOptions } from "./options";
import { useCallback, useEffect, useState } from "react";
import { useMessages, useTranslations } from "next-intl";
import { ArrowLeft, Bell, BellRing, ChevronRight, X } from "lucide-react";
import { db, problem } from "./account";
import { useMoment } from "./reservations";
import { wording, type Notice } from "../lib/notices";
import { FlashNear, Wishes, type Place } from "./daily";
import { alertState, turnOff, turnOn, type AlertState } from "../lib/push";

type Settings = {
  key: string | null;
  want_reminders: number;
  want_shops: number;
  want_searches: number;
  want_orders: number;
  want_tips: number;
  runs_shop: number;
  follows: { id: string; name: string }[];
  searches: {
    id: string;
    words: string;
    category: string;
    max: number | null;
    radius: number | null;
    tags: string[];
  }[];
};
export default function Inbox({
  back,
  open,
  changed,
  near,
  place,
  wishes,
}: {
  near: string | null;
  place: Place;
  wishes: string[];
  back: () => void;
  open: (n: Notice) => void;
  changed: () => void;
}) {
  const { category } = useOptions();
  const t = useTranslations(),
    words = useMessages() as Record<string, string>,
    moment = useMoment();
  const [rows, setRows] = useState<Notice[] | null>(null),
    [settings, setSettings] = useState<Settings | null>(null),
    [state, setState] = useState<AlertState>("off"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    const [list, prefs] = await Promise.all([
      db!.rpc("inbox"),
      db!.rpc("alert_settings"),
    ]);
    if (list.error || prefs.error) return setError("failed");
    setError("");
    setRows(list.data);
    setSettings(prefs.data);
    if (list.data[0] && !list.data[0].seen) {
      await db!.rpc("seen", { target: list.data[0].id });
      changed();
    }
  }, []);
  useEffect(() => {
    load();
    alertState().then(setState);
    const fresh = () => document.hidden || load();
    navigator.serviceWorker?.addEventListener("message", fresh);
    document.addEventListener("visibilitychange", fresh);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", fresh);
      document.removeEventListener("visibilitychange", fresh);
    };
  }, [load]);
  async function save(action: string, body: object) {
    const { error } = await db!.rpc(action, body);
    if (error) setError(problem(error));
    else await load();
    changed();
  }
  async function flip() {
    setBusy(true);
    setError("");
    try {
      if (state === "on") {
        await turnOff();
        setState("off");
      } else setState(await turnOn(settings!.key!));
    } catch {
      setError("alertsFailed");
    }
    setBusy(false);
  }
  return (
    <div className="business inbox">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      <h1>{t("alerts")}</h1>
      {error && (
        <p role="alert">
          {t(error)} <button onClick={load}>{t("refresh")}</button>
        </p>
      )}
      {settings && (
        <section className="shop">
          <div className="row">
            {state === "on" ? <BellRing /> : <Bell />}
            <strong>{t(state === "on" ? "alertsOn" : "alertsOff")}</strong>
          </div>
          {state === "blocked" || state === "install" || state === "none" ? (
            <p>{t("alerts_" + state)}</p>
          ) : settings.key ? (
            <button
              className={state === "on" ? "" : "primary"}
              disabled={busy}
              onClick={flip}
            >
              {t(busy ? "busy" : state === "on" ? "turnOff" : "turnOn")}
            </button>
          ) : (
            <p>{t("not_configured")}</p>
          )}
          <details>
            <summary>{t("chooseAlerts")}</summary>
            {(
              [
                "want_reminders",
                "want_shops",
                "want_searches",
                ...(settings.runs_shop ? ["want_orders", "want_tips"] : []),
              ] as ("want_reminders" | "want_orders")[]
            ).map((k) => (
              <label className="switch" key={k}>
                <input
                  type="checkbox"
                  checked={!!settings[k]}
                  onChange={(e) =>
                    save("set_alerts", { [k]: e.target.checked })
                  }
                />
                {t(k)}
              </label>
            ))}
            <FlashNear
              near={near}
              place={place}
              save={(body) => save("flash_near", body)}
            />
            <p>{t("alwaysTold")}</p>
            <h3>{t("productAlerts")}</h3>
            <Wishes
              chosen={wishes}
              toggle={(product, on) => save("wish", { product, on })}
            />
            <h3>{t("followed")}</h3>
            {!settings.follows.length && <p>{t("noFollows")}</p>}
            {settings.follows.map((f) => (
              <div className="orderRow" key={f.id}>
                <strong>{f.name}</strong>
                <button
                  className="ml-auto"
                  aria-label={t("unfollow") + " " + f.name}
                  onClick={() => save("follow", { shop: f.id, on: false })}
                >
                  <X />
                </button>
              </div>
            ))}
            <h3>{t("searches")}</h3>
            {!settings.searches.length && <p>{t("noSearches")}</p>}
            {settings.searches.map((s) => {
              const name = [
                s.words,
                s.category && category(s.category),
                s.max && "≤ £" + (s.max / 100).toFixed(2),
                s.radius && "≤ " + s.radius + " mi",
                ...s.tags.map((k) => t(k)),
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <div className="orderRow" key={s.id}>
                  <strong>{name}</strong>
                  <button
                    className="ml-auto"
                    aria-label={t("dropSearch") + " " + name}
                    onClick={() => save("drop_search", { target: s.id })}
                  >
                    <X />
                  </button>
                </div>
              );
            })}
          </details>
        </section>
      )}
      {!rows && !error && <p role="status">{t("busy")}</p>}
      {rows?.length === 0 && (
        <div className="empty">
          <p>{t("noAlerts")}</p>
        </div>
      )}
      {rows?.map((n) => {
        const { title, body } = wording(n, words);
        return (
          <button
            className={"noticeRow" + (n.seen ? "" : " fresh")}
            key={n.id}
            onClick={() => open(n)}
          >
            <span>
              <strong>{title}</strong>
              <span>{body}</span>
              <small>{moment(n.created)}</small>
            </span>
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
}
