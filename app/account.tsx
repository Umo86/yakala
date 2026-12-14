import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { renew, turnOff } from "../lib/push";
import { claimReferral } from "../lib/arrivals";
import { PaperLinks } from "./papers";
import { InstallLink } from "./install";
import { useOptions } from "./options";

export const db =
  process.env.NEXT_PUBLIC_WORKER === "1"
    ? {
        async rpc(action: string, body: unknown = {}) {
          try {
            const res = await fetch(
              (/^(marketplace$|options$|reviews$|claims$|auth\/)/.test(action)
                ? "/api/"
                : "/api/private/") + action,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              },
            );
            const data = await res.json();
            return res.ok ? { data, error: null } : { data: null, error: data };
          } catch (error) {
            return { data: null, error };
          }
        },
      }
    : null;
const problems = [
  "bad_email",
  "bad_code",
  "slow_down",
  "not_configured",
  "signed_out",
  "banned",
  "open_limit",
  "sold_out",
  "closed",
  "bad_scan",
  "other_shop",
  "stock_changed",
  "bad_photo",
  "suspended",
  "search_limit",
  "test_only",
  "bad_opens",
  "feature_off",
  "template_limit",
  "needs_date",
  "already_staff",
  "staff_limit",
  "invite_gone",
  "cant_rate",
  "cant_appeal",
  "reward_used",
  "cancel_plan",
  "admin_stays",
  "confirm_date",
  "not_registered",
  "already_reported",
  "flash_limit",
  "flash_end",
  "duplicate",
  "offer_gone",
  "offer_closed",
  "offer_once",
  "offer_daily",
  "offer_full",
  "branch_limit",
  "submission_limit",
  "plan_gone",
  "boost_on",
  "boost_late",
  "draft_start",
  "draft_limit",
  "draft_failed",
];
/** The translation key that explains an error from the server. */
export const problem = (e: any): string =>
  problems.includes(e?.message) ? e.message : "failed";
const nobody = {
  email: "",
  uid: "",
  lang: "",
  unread: 0,
  assigned: [] as string[],
  follows: [] as string[],
  wishes: [] as string[],
  near: null as string | null,
  early: false,
  invites: [] as { id: string; shop: string }[],
};
export function useAccount() {
  const [account, set] = useState(nobody);
  const reload = useCallback(async () => {
    if (!db) return;
    const { data, error } = await db.rpc("me");
    if (!error) {
      set(data || nobody);
      localStorage.setItem("yakala-uid", data?.uid || "");
    } else {
      // Without signal, remember who was here so their saved codes still open.
      const uid = localStorage.getItem("yakala-uid") || "";
      set((old) => (old.uid ? old : { ...nobody, uid }));
    }
  }, []);
  useEffect(() => {
    reload();
    const wake = () => document.hidden || reload();
    const timer = setInterval(wake, 60000);
    window.addEventListener("online", reload);
    document.addEventListener("visibilitychange", wake);
    navigator.serviceWorker?.addEventListener("message", wake);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", reload);
      document.removeEventListener("visibilitychange", wake);
      navigator.serviceWorker?.removeEventListener("message", wake);
    };
  }, [reload]);
  const { uid, email } = account;
  useEffect(() => {
    if (!uid || !email) return;
    renew().catch(() => {});
    claimReferral();
  }, [uid, email]);
  return { ...account, reload };
}
function SignIn({ done, failed }: { done: () => void; failed: boolean }) {
  const t = useTranslations(),
    lang = useLocale(),
    { signin } = useOptions(),
    [email, setEmail] = useState(""),
    [code, setCode] = useState(""),
    [sent, setSent] = useState(false),
    [test, setTest] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(failed ? "error" : "");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { data, error } = await (sent
      ? db!.rpc("auth/verify", { email, code })
      : db!.rpc("auth/code", { email, lang }));
    setBusy(false);
    if (error) setError(problem(error));
    else if (sent) done();
    else {
      // Only the private test site answers with the code.
      setTest(!!data?.code);
      setCode(data?.code || "");
      setSent(true);
    }
  }
  return (
    <form className="signIn" onSubmit={submit}>
      <p>
        {t(test && sent ? "testCode" : sent ? "codeSent" : "signNote", {
          email,
        })}
      </p>
      {!sent &&
        signin.map((way) => (
          <a className="wide row via" key={way} href={"/api/auth/" + way}>
            {t("via", { provider: way === "apple" ? "Apple" : "Google" })}
          </a>
        ))}
      {sent ? (
        <label>
          {t("sixDigits")}
          <input
            key="code"
            className="wide codeInput"
            autoFocus
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
      ) : (
        <label>
          {t("email")}
          <input
            key="email"
            className="wide"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
      )}
      {error && <p role="alert">{t(error)}</p>}
      <button className="wide primary" disabled={busy}>
        {t(busy ? "busy" : sent ? "sign" : "send")}
      </button>
      {sent && (
        <button
          type="button"
          className="wide"
          disabled={busy}
          onClick={() => {
            setSent(false);
            setCode("");
            setError("");
          }}
        >
          {t("otherEmail")}
        </button>
      )}
    </form>
  );
}
export function Account({
  email,
  assigned,
  open,
  done,
  leave,
  failed,
}: {
  email: string;
  assigned: string[];
  open: (s: string) => void;
  done: () => void;
  leave: () => void;
  failed: boolean;
}) {
  const t = useTranslations();
  return (
    <>
      <h2>{t(email ? "account" : "sign")}</h2>
      {email ? (
        <>
          <p>{email}</p>
          {assigned.map((r) => (
            <span className="badge" key={r}>
              {t(r)}
            </span>
          ))}
          <button className="wide" onClick={() => open("perks")}>
            {t("perks")}
            <ChevronRight />
          </button>
          <button className="wide" onClick={() => open("privacy")}>
            {t("yourData")}
            <ChevronRight />
          </button>
          <button
            className="wide"
            onClick={async () => {
              // The next person on this phone must not get these alerts.
              await turnOff().catch(() => {});
              await db!.rpc("auth/logout");
              leave();
            }}
          >
            {t("out")}
          </button>
        </>
      ) : db ? (
        <>
          <SignIn done={done} failed={failed} />
          <p>{t("signTerms")}</p>
          <PaperLinks apart />
        </>
      ) : (
        <p>{t("authoff")}</p>
      )}
      {(!db || assigned.some((r) => r === "owner" || r === "staff")) && (
        <button className="wide" onClick={() => open("post")}>
          {t("manage")}
        </button>
      )}
      <BusinessLinks email={email} assigned={assigned} open={open} />
      <InstallLink />
      {!db && <h3>{t("views")}</h3>}
      {!db &&
        ["owner", "staff", "admin"].map((r) => (
          <button className="wide" key={r} onClick={() => open(r)}>
            {t(r)}
            <ChevronRight />
          </button>
        ))}
    </>
  );
}

function BusinessLinks({
  email,
  assigned,
  open,
}: {
  email: string;
  assigned: string[];
  open: (r: string) => void;
}) {
  const t = useTranslations();
  return (
    <>
      {(!db || email) && (
        <button className="wide primary" onClick={() => open("apply")}>
          {t("join")}
        </button>
      )}
      {db && assigned.includes("admin") && (
        <button className="wide" onClick={() => open("admin")}>
          {t("admin")}
        </button>
      )}
      {(!db || assigned.includes("admin")) && (
        <button className="wide" onClick={() => open("review")}>
          {t("queue")}
        </button>
      )}
    </>
  );
}
