import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";

export const db =
  process.env.NEXT_PUBLIC_WORKER === "1"
    ? {
        async rpc(action: string, body: unknown = {}) {
          try {
            const res = await fetch(
              (action === "marketplace" ? "/api/" : "/api/private/") + action,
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
export function useAccount() {
  const [account, set] = useState({
    email: "",
    uid: "",
    assigned: [] as string[],
  });
  useEffect(() => {
    db?.rpc("me").then(({ data }) => {
      if (data) set(data);
    });
  }, []);
  return account;
}
export function Account({
  email,
  assigned,
  open,
}: {
  email: string;
  assigned: string[];
  open: (s: string) => void;
}) {
  const t = useTranslations(),
    [status, T] = useState("");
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
          <button
            className="wide"
            onClick={async () => {
              location.assign("/cdn-cgi/access/logout");
            }}
          >
            {t("out")}
          </button>
        </>
      ) : db ? (
        <a className="wide primary" href="/api/private/login">
          {t("sign")}
        </a>
      ) : (
        <p>{t("authoff")}</p>
      )}
      {status && <p role="status">{t(status)}</p>}
      {(!db || assigned.some((r) => r === "owner" || r === "staff")) && (
        <button className="wide" onClick={() => open("post")}>
          {t("manage")}
        </button>
      )}
      <BusinessLinks email={email} assigned={assigned} open={open} />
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
      {(!db || assigned.includes("admin")) && (
        <button className="wide" onClick={() => open("review")}>
          {t("queue")}
        </button>
      )}
    </>
  );
}
