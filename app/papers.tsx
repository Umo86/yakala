import { useTranslations } from "next-intl";

export const papers = ["about", "terms", "privacy"] as const;
export type PaperName = (typeof papers)[number];
export function PaperLinks({ apart = false }: { apart?: boolean }) {
  const t = useTranslations();
  return (
    <span className="row paperLinks">
      {papers
        .filter((k) => !apart || k !== "about")
        .map((k) => (
          <a
            key={k}
            href={"#" + k}
            {...(apart ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {t("paper_" + k)}
          </a>
        ))}
    </span>
  );
}
