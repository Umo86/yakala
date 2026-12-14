export const categories = [
  "food",
  "grocery",
  "bakery",
  "household",
  "beauty",
  "clothing",
  "other",
];
/** Shops and deals in these categories follow the food rules. */
export const foods = ["food", "grocery", "bakery"];
export const ratings = ["", "5", "4", "3", "2", "1", "0", "awaiting", "exempt"];
export const reasons = ["unsafe", "allergens", "wrong", "refused", "other"];
export type Details = {
  name: string;
  category: string;
  address: string;
  postcode: string;
  phone: string;
  hours: string;
  logo: string | null;
  registered?: boolean;
};
export type Application = Details & {
  id: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
  submitted: string;
  applicant: string | null;
  claim?: string;
  known_phone?: string | null;
  inviter?: string | null;
  main_shop?: string | null;
};
export const sample: Details = {
  name: "Ada Bakery",
  category: "bakery",
  address: "12 Example Street, London",
  postcode: "N4 1AA",
  phone: "02079460000",
  hours: "Mon–Sat 08:00–18:00",
  logo: null,
  registered: true,
};
export async function thumbnail(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw Error();
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const size = Math.min(image.width, image.height);
    canvas
      .getContext("2d")!
      .drawImage(
        image,
        (image.width - size) / 2,
        (image.height - size) / 2,
        size,
        size,
        0,
        0,
        192,
        192,
      );
    const data = canvas.toDataURL("image/webp", 0.8);
    if (!data.startsWith("data:image/webp;base64,") || data.length > 90000)
      throw Error();
    return data;
  } finally {
    image.close();
  }
}
