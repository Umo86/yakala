import { Fragment, useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Clock3, MapPin, Navigation, Store } from "lucide-react";
import QRCode from "qrcode";
import { db, problem } from "./account";
import { london } from "../lib/market";
import { Rate, Strikes } from "./reviews";
import { InstallCard } from "./install";

export type Booking = {
  id: string;
  title: string;
  quantity: number;
  price: number;
  status: string;
  starts: number;
  expires: number;
  code?: string;
  token?: string;
  photo?: string;
  shop?: string;
  address?: string;
  settled?: number;
  stars?: number | null;
  words?: string | null;
  reply?: string | null;
  review_hidden?: number | null;
  staff?: number;
};
type Standing = {
  offset: number;
  strikes: number;
  strike_limit: number;
  strike_days: number;
  ban_days: number;
  banned_until: number;
  strike_rows: any[];
  rows: Booking[];
};
export const pounds = (pence: number) => "£" + (pence / 100).toFixed(2);

/** The server's clock, so a wrong phone clock cannot mislead a countdown. */
export function useServerClock(offset = 0) {
  const [time, setTime] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return time + offset;
}
export function useMoment() {
  const locale = useLocale();
  return (ms: number) => {
    const text = london(new Date(ms));
    return text.slice(0, 10) === london().slice(0, 10)
      ? text.slice(11)
      : new Date(ms).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", {
          timeZone: "Europe/London",
          weekday: "short",
          day: "numeric",
          month: "short",
        }) +
          ", " +
          text.slice(11);
  };
}
export function Countdown({
  starts,
  expires,
  now,
}: {
  starts: number;
  expires: number;
  now: number;
}) {
  const t = useTranslations(),
    moment = useMoment();
  const left = Math.max(0, Math.floor((expires - now) / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  if (now < starts)
    return (
      <p className="countdown">
        <span>{t("opens")}</span>
        <strong>
          {moment(starts)} – {moment(expires)}
        </strong>
      </p>
    );
  return (
    <p className={"countdown" + (left < 600 ? " soon" : "")} role="timer">
      <span>{t("collectIn")}</span>
      <strong>
        {left >= 3600 && Math.floor(left / 3600) + ":"}
        {two(Math.floor(left / 60) % 60)}:{two(left % 60)}
      </strong>
      <span>{t("collectBy", { time: moment(expires) })}</span>
    </p>
  );
}

const KEY = "yakala-reservations";
export const forgetReservations = () => localStorage.removeItem(KEY);
export default function Reservations({
  uid,
  signIn,
  explore,
  changed,
}: {
  uid: string;
  signIn: () => void;
  explore: () => void;
  changed: () => void;
}) {
  const t = useTranslations(),
    moment = useMoment();
  const [data, setData] = useState<Standing | null>(null),
    [offline, setOffline] = useState(false),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!uid) return;
    const { data: fresh, error } = await db!.rpc("my_reservations");
    if (fresh) {
      const data = { ...fresh, offset: fresh.now - Date.now() };
      setData(data);
      localStorage.setItem(KEY, JSON.stringify({ uid, data }));
    }
    setOffline(!!error);
  }, [uid]);
  useEffect(() => {
    // Show the last saved codes first, so they appear even without signal.
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    setData(uid && saved?.uid === uid ? saved.data : null);
    load();
    const timer = setInterval(() => document.hidden || load(), 20000);
    const wake = () => document.hidden || load();
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [uid, load]);
  const now = useServerClock(data?.offset);
  if (!uid)
    return (
      <div className="empty">
        <p>{t("signToReserve")}</p>
        <button className="primary" onClick={signIn}>
          {t("sign")}
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="empty">
        <p role="status">{t(offline ? "failed" : "busy")}</p>
        {offline && (
          <button className="primary" onClick={load}>
            {t("refresh")}
          </button>
        )}
      </div>
    );
  const open = data.rows.filter((r) => r.status === "reserved"),
    past = data.rows.filter((r) => r.status !== "reserved");
  async function cancel(id: string) {
    const { error } = await db!.rpc("cancel_reservation", { target: id });
    setError(error ? problem(error) : "");
    await load();
    changed();
  }
  return (
    <div className="bookings">
      {offline && (
        <p className="notice" role="status">
          {t("offlineCodes")}
        </p>
      )}
      {data.banned_until > now ? (
        <p className="notice warn">
          {t("bannedUntil", { date: moment(data.banned_until) })}
        </p>
      ) : (
        data.strikes > 0 && (
          <p className="notice warn">
            {t("strikeCount", { n: data.strikes, max: data.strike_limit })}{" "}
            {t("strikeRule", {
              max: data.strike_limit,
              days: data.strike_days,
              ban: data.ban_days,
            })}
          </p>
        )
      )}
      <Strikes rows={data.strike_rows} done={load} />
      {error && <p role="alert">{t(error)}</p>}
      {open.map((r) => (
        <Ticket key={r.id} row={r} now={now} cancel={() => cancel(r.id)} />
      ))}
      {open.length > 0 && <InstallCard />}
      {!open.length && (
        <div className="empty">
          <p>{t("nothingReserved")}</p>
          <button className="primary" onClick={explore}>
            {t("browse")}
          </button>
        </div>
      )}
      {past.length > 0 && (
        <>
          <h2>{t("history")}</h2>
          {past.map((r) => (
            <Fragment key={r.id}>
              <article className="pastRow">
                <img src={r.photo} alt="" />
                <div>
                  <strong>
                    {r.quantity} × {r.title}
                  </strong>
                  <p>
                    {r.shop} · {pounds(r.price * r.quantity)} ·{" "}
                    {moment(r.starts)}
                  </p>
                </div>
                <span className={"badge st_" + r.status}>
                  {t("st_" + r.status)}
                </span>
              </article>
              {r.status === "collected" &&
                !r.staff &&
                !offline &&
                now < r.settled! + 90 * 86400000 && (
                  <Rate row={r} done={load} />
                )}
            </Fragment>
          ))}
        </>
      )}
    </div>
  );
}
function Ticket({
  row: r,
  now,
  cancel,
}: {
  row: Booking;
  now: number;
  cancel: () => Promise<void>;
}) {
  const t = useTranslations(),
    [qr, setQr] = useState(""),
    [sure, setSure] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    QRCode.toDataURL(r.token!, { width: 520, margin: 2 }).then(setQr);
  }, [r.token]);
  return (
    <article className="ticket">
      <div className="ticketCode">
        {qr && <img src={qr} alt={t("qrAlt")} width={240} height={240} />}
        <p>{t("codeLabel")}</p>
        <strong className="shortCode">
          {r.code!.slice(0, 3)} {r.code!.slice(3)}
        </strong>
      </div>
      <div className="ticketInfo">
        <Countdown starts={r.starts} expires={r.expires} now={now} />
        <h2>
          {r.quantity} × {r.title}
        </h2>
        <p className="row">
          <Store size={17} />
          {r.shop}
        </p>
        <p className="row">
          <MapPin size={17} />
          {r.address}
        </p>
        <p className="row">
          <Clock3 size={17} />
          {t("missRule")}
        </p>
        <p className="total">
          {t("payInStore")} <strong>{pounds(r.price * r.quantity)}</strong>
        </p>
        <a
          className="primary row"
          href={
            "https://www.google.com/maps/dir/?api=1&destination=" +
            encodeURIComponent(r.address || "")
          }
          target="_blank"
          rel="noreferrer"
        >
          <Navigation />
          {t("directions")}
        </a>
        {sure ? (
          <div className="row sure">
            <button
              className="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await cancel();
                setBusy(false);
              }}
            >
              {t("confirmCancel")}
            </button>
            <button disabled={busy} onClick={() => setSure(false)}>
              {t("keepIt")}
            </button>
          </div>
        ) : (
          <button onClick={() => setSure(true)}>{t("cancelBooking")}</button>
        )}
      </div>
    </article>
  );
}
