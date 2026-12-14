import { fold } from "./notices";
/**
 * Products customers can follow with one tap, and how to spot them in a title.
 * The patterns run on folded text: lower case, without Turkish accents.
 */
const patterns: Record<string, RegExp> = {
  simit: /\bsimit/,
  bread: /\b(ekmek|bread\b|loaf|loaves|somun|bazlama)/,
  pogaca: /\b(pogaca|acma\b)/,
  borek: /\bborek/,
  pide: /\bpide/,
  lahmacun: /\blahmacun/,
  kebab: /\b(kebab|kebap|shish|sis\b|doner|kofte|izgara)/,
  soup: /\b(corba|soup)/,
  meze: /\b(meze|hummus|humus\b|cacik)/,
  breakfast: /\b(kahvalti|breakfast)/,
  baklava: /\bbaklava/,
  kunefe: /\b(kunefe|kunafa|kanafeh)/,
  cake: /\b(cakes?\b|kek\b|yas pasta)/,
  cheese: /\b(peynir|cheeses?\b|kasar|hellim|halloumi|feta\b)/,
  olives: /\b(zeytin(?!yag)|olives?\b(?! oil))/,
  greens: /\b(meyve|sebze|fruit|veg\b|vegetable)/,
  meat: /\b(et\b|kuzu|dana\b|kiyma|sucuk|meat\b|lamb|beef|mince\b)/,
};
export const products = [...Object.keys(patterns), "bag"];
/** The followed products a piece of text is about. */
export const spot = (text: string) => {
  const plain = fold(text);
  return Object.keys(patterns).filter((k) => patterns[k].test(plain));
};
/** The followed products a deal is about. A bag's contents are in its description. */
export const inDeal = (d: {
  title?: string;
  description?: string;
  bag?: boolean;
}) =>
  d.bag
    ? [...spot(d.title + " " + (d.description || "")), "bag"]
    : spot(d.title || "");
