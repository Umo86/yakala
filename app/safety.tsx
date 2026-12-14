import { useState } from "react";
import { useTranslations } from "next-intl";
import { Flag as Report, ShieldCheck } from "lucide-react";
import { db, problem } from "./account";
import { reasons } from "../lib/business";

/** "Report a problem", on every shop page and deal. */
export function ReportProblem({
  shop,
  deal,
  uid,
  signIn,
}: {
  shop: string;
  deal?: string;
  uid: string;
  signIn: () => void;
}) {
  const t = useTranslations(),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState("");
  if (!db) return null;
  if (sent)
    return (
      <p role="status" className="notice">
        {t("reportSent")}
      </p>
    );
  if (!open)
    return (
      <button
        className="reportButton"
        onClick={() => (uid ? setOpen(true) : signIn())}
      >
        <Report size={16} />
        {t("reportProblem")}
      </button>
    );
  return (
    <form
      className="reportBox"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setBusy(true);
        const { error } = await db!.rpc("report_problem", {
          shop,
          target: deal || null,
          reason: form.get("reason"),
          words: String(form.get("words")).trim(),
        });
        setBusy(false);
        setError(error ? problem(error) : "");
        if (!error) setSent(true);
      }}
    >
      <strong>{t("reportProblem")}</strong>
      <label>
        {t("whatWrong")}
        <select name="reason" required defaultValue="">
          <option value="" disabled>
            {t("choose")}
          </option>
          {reasons.map((k) => (
            <option key={k} value={k}>
              {t("why_" + k)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("tellMore")}
        <textarea name="words" required minLength={5} maxLength={500} />
      </label>
      <p>{t("reportPrivate")}</p>
      {error && <p role="alert">{t(error)}</p>}
      <div className="row">
        <button className="primary" disabled={busy}>
          {t(busy ? "busy" : "sendReport")}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

/** The rating is typed in by the shop, so it always comes with a way to check it. */
export function Hygiene({ value }: { value?: string }) {
  const t = useTranslations();
  return (
    <p className="row hygiene">
      <ShieldCheck />
      <span>
        {t("hygiene")}:{" "}
        <strong>
          {!value
            ? t("hygieneNone")
            : /^\d$/.test(value)
              ? t("hygieneOf", { n: value })
              : t("hygiene_" + value)}
        </strong>{" "}
        <a href="https://ratings.food.gov.uk/" target="_blank" rel="noreferrer">
          {t("hygieneCheck")}
        </a>
      </span>
    </p>
  );
}
