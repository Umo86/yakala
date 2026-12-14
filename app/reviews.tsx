import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Star } from "lucide-react";
import { db, problem } from "./account";
import { useMoment, type Booking } from "./reservations";

export function Rating({ value, count }: { value: number; count: number }) {
  const t = useTranslations(),
    locale = useLocale();
  const n = value.toLocaleString(locale, { minimumFractionDigits: 1 });
  return (
    <span className="rating" role="img" aria-label={t("rated", { n, count })}>
      <Star size={15} fill="currentColor" aria-hidden="true" />
      {n} <span>({count})</span>
    </span>
  );
}

export function Stars({ n }: { n: number }) {
  const t = useTranslations();
  return (
    <span className="stars" role="img" aria-label={t("starCount", { n })}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={17}
          fill={i <= n ? "currentColor" : "none"}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/** Rate a collected reservation, or change what was said. */
export function Rate({
  row,
  done,
}: {
  row: Booking;
  done: () => Promise<void>;
}) {
  const t = useTranslations(),
    [open, setOpen] = useState(false),
    [stars, setStars] = useState(row.stars || 0),
    [words, setWords] = useState(row.words || ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function act(action: string, body: object) {
    setBusy(true);
    const { error } = await db!.rpc(action, { target: row.id, ...body });
    setError(error ? problem(error) : "");
    if (!error) {
      await done();
      setOpen(false);
      if (action === "drop_review") {
        setStars(0);
        setWords("");
      }
    }
    setBusy(false);
  }
  if (!open)
    return (
      <div className="rateBox">
        {row.stars ? (
          <>
            <Stars n={row.stars} />
            {row.words && <p>{row.words}</p>}
            {!!row.review_hidden && <p>{t("reviewHidden")}</p>}
            {row.reply && (
              <p className="reply">
                <strong>{t("shopReply")}</strong> {row.reply}
              </p>
            )}
          </>
        ) : null}
        <button
          aria-label={t(row.stars ? "changeReview" : "rate") + ": " + row.title}
          onClick={() => setOpen(true)}
        >
          <Star size={17} />
          {t(row.stars ? "changeReview" : "rate")}
        </button>
      </div>
    );
  return (
    <form
      className="rateBox"
      onSubmit={(e) => {
        e.preventDefault();
        act("rate", { stars, words });
      }}
    >
      <fieldset className="pickStars" disabled={busy}>
        <legend>{t("howWas", { shop: row.shop! })}</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n}>
            <input
              type="radio"
              name={"stars-" + row.id}
              required
              aria-label={t("starCount", { n })}
              checked={stars === n}
              onChange={() => setStars(n)}
            />
            <Star
              size={30}
              fill={n <= stars ? "currentColor" : "none"}
              aria-hidden="true"
            />
          </label>
        ))}
      </fieldset>
      <label>
        {t("reviewWords")}
        <textarea
          maxLength={500}
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
      </label>
      <p>{t("reviewPublic")}</p>
      {error && <p role="alert">{t(error)}</p>}
      <div className="row">
        <button className="primary" disabled={busy || !stars}>
          {t(busy ? "busy" : "sendReview")}
        </button>
        {row.stars ? (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => act("drop_review", {})}
          >
            {t("deleteReview")}
          </button>
        ) : null}
        <button type="button" disabled={busy} onClick={() => setOpen(false)}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

/** What other customers said, on the shop's public page. */
export function ShopReviews({ shop }: { shop: string }) {
  const t = useTranslations(),
    moment = useMoment(),
    [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    let live = true;
    db!.rpc("reviews", { shop }).then(({ data }) => {
      if (live && data) setRows(data);
    });
    return () => {
      live = false;
    };
  }, [shop]);
  if (!rows.length) return null;
  return (
    <section className="reviews">
      <h2>{t("reviews")}</h2>
      {rows.map((r) => (
        <article key={r.id}>
          <div className="row">
            <Stars n={r.stars} />
            <small>{moment(r.created).split(", ")[0]}</small>
          </div>
          {r.words && <p>{r.words}</p>}
          {r.reply && (
            <p className="reply">
              <strong>{t("shopReply")}</strong> {r.reply}
            </p>
          )}
        </article>
      ))}
    </section>
  );
}

/** Active strikes, each with one chance to dispute it. */
export function Strikes({
  rows,
  done,
}: {
  rows: any[];
  done: () => Promise<void>;
}) {
  const t = useTranslations(),
    moment = useMoment(),
    [open, setOpen] = useState(0),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (!rows?.length) return null;
  return (
    <details className="strikes">
      <summary>{t("myStrikes", { n: rows.length })}</summary>
      {error && <p role="alert">{t(error)}</p>}
      {rows.map((s) => (
        <div className="strike" key={s.id}>
          <p>
            <strong>{s.title}</strong> · {s.shop}
          </p>
          <p>
            {t("st_" + s.status)} {moment(s.created)} ·{" "}
            {t("strikeEnds", { date: moment(s.expires) })}
          </p>
          {s.answer ? (
            <p className="reply">
              <strong>{t("appealAnswer")}</strong> {s.answer}
            </p>
          ) : s.appeal ? (
            <p>{t("appealSent")}</p>
          ) : open === s.id ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const { error } = await db!.rpc("appeal", {
                  target: s.id,
                  note,
                });
                await done();
                setBusy(false);
                setError(error ? problem(error) : "");
                if (!error) {
                  setOpen(0);
                  setNote("");
                }
              }}
            >
              <label>
                {t("appealWhy")}
                <textarea
                  required
                  minLength={10}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <div className="row">
                <button className="primary" disabled={busy}>
                  {t(busy ? "busy" : "appealSend")}
                </button>
                <button type="button" onClick={() => setOpen(0)}>
                  {t("cancel")}
                </button>
              </div>
            </form>
          ) : (
            <button
              aria-label={t("appealStart") + ": " + s.title}
              onClick={() => {
                setOpen(s.id);
                setNote("");
              }}
            >
              {t("appealStart")}
            </button>
          )}
        </div>
      ))}
    </details>
  );
}
