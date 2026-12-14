export type Notice = {
  id: number;
  kind: string;
  data: {
    title?: string;
    shop?: string;
    deal?: string;
    note?: string;
    time?: number;
    business?: string;
  };
  created: number;
  seen: number;
};
/** Wording shared by the in-app list and the phone alert. */
export function wording(
  { kind, data }: Pick<Notice, "kind" | "data">,
  words: Record<string, string>,
) {
  const time = data.time
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        hour: "2-digit",
        minute: "2-digit",
      }).format(data.time)
    : "";
  const fill = (text = "") =>
    text.replace(
      /\{(title|shop|note|time)\}/g,
      (_, key) => ({ ...data, time })[key as "shop"] || "",
    );
  return {
    title: fill(words["n_" + kind]),
    body: fill(words["n_" + kind + "_body"]),
  };
}
/** Lower case without accents, so "şiş" and "sis" find each other. */
export const fold = (text: string) =>
  text
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/\s+/g, " ")
    .trim();
