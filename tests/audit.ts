import type { Page } from "@playwright/test";

/**
 * Accessibility problems on the screen as it is now: names, labels, contrast,
 * tap size, headings and sideways scrolling. It finds common mistakes and does
 * not replace trying the app with a screen reader.
 */
export const audit = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found = new Set<string>();
    const open = document.querySelector("dialog[open]");
    const root = open || document.body;
    const all = [...root.querySelectorAll<HTMLElement>("*")].filter(
      (el) =>
        el.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        }) &&
        !el.closest("[aria-hidden=true],.leaflet-container,script,style") &&
        (open || !el.closest("dialog")),
    );
    const say = (el: Element, what: string) =>
      found.add(
        `${what}: <${el.tagName.toLowerCase()} class="${el.getAttribute("class") || ""}"> ${(el.textContent || "").trim().slice(0, 40)}`,
      );
    // Colours can be written in any format, so the browser converts them.
    const pen = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    const rgba = (colour: string) => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: number[], under: number[]) =>
      [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const light = (c: number[]) => {
      const [r, g, b] = c.map((v) =>
        v / 255 <= 0.04045
          ? v / 255 / 12.92
          : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** What is behind an element, or null when that is a picture. */
    const behind = (el: Element | null): number[] | null => {
      if (!el) return [255, 255, 255];
      const s = getComputedStyle(el);
      if (s.backgroundImage !== "none" || el.matches(".banner")) return null;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0.99) return c.slice(0, 3);
      const under = behind(el.parentElement);
      return under && over(c, under);
    };
    const name = (el: HTMLElement) => {
      const by = el.getAttribute("aria-labelledby");
      return (
        el.getAttribute("aria-label") ||
        (by && document.getElementById(by)?.textContent) ||
        (el as HTMLInputElement).labels?.[0]?.textContent ||
        el.textContent ||
        el.querySelector("img[alt]:not([alt=''])")?.getAttribute("alt") ||
        ""
      ).trim();
    };
    const ids = new Map<string, number>();
    let level = 0;
    for (const el of all) {
      if (el.id) ids.set(el.id, (ids.get(el.id) || 0) + 1);
      const tag = el.tagName,
        box = el.getBoundingClientRect();
      if (tag === "IMG" && !el.hasAttribute("alt"))
        say(el, "image without alt");
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) {
        const label =
          el.getAttribute("aria-label") ||
          (el as HTMLInputElement).labels?.[0]?.textContent?.trim();
        if (!label && (el as HTMLInputElement).type !== "hidden")
          say(el, "field without label");
      }
      if (
        /^(BUTTON|A|SUMMARY)$/.test(tag) ||
        el.getAttribute("role") === "button"
      ) {
        if (!name(el)) say(el, "control without name");
        // 24 by 24 is the minimum in WCAG 2.2. Links inside sentences are exempt.
        if (
          (box.width < 24 || box.height < 24) &&
          !(tag === "A" && getComputedStyle(el).display === "inline")
        )
          say(
            el,
            `small target ${Math.round(box.width)}x${Math.round(box.height)}`,
          );
      }
      const h = /^H([1-6])$/.exec(tag);
      // Headings inside buttons are read as part of the button.
      if (h && !el.closest("button")) {
        if (level && +h[1] > level + 1) say(el, `heading jumps from h${level}`);
        level = +h[1];
      }
      const text = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent!.trim(),
      );
      const disabled = el.closest(":disabled");
      if (text && !disabled && box.width > 1 && tag !== "OPTION") {
        const s = getComputedStyle(el),
          back = behind(el);
        if (back) {
          const front = over(rgba(s.color), back),
            [a, b] = [light(front), light(back)],
            ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          const size = parseFloat(s.fontSize),
            large = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700);
          if (ratio < (large ? 3 : 4.5))
            say(el, `contrast ${ratio.toFixed(2)}`);
        }
      }
    }
    for (const [id, n] of ids) if (n > 1) found.add("id used twice: " + id);
    if (!open) {
      const h1 = all.filter((el) => el.tagName === "H1").length;
      if (h1 !== 1)
        found.add(
          `h1 count ${h1}: ` +
            all
              .filter((el) => el.tagName === "H1")
              .map((el) => el.textContent)
              .join(" / "),
        );
      const wide = document.documentElement.scrollWidth - innerWidth;
      if (wide > 0) found.add(`page is ${wide}px too wide`);
    } else if (!open.getAttribute("aria-label"))
      found.add("dialog without name");
    if (!document.documentElement.lang) found.add("no language set");
    return [...found];
  });
