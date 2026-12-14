/** A tall picture of a deal, sized for an Instagram story. */
export async function story(d: {
  photo: string;
  title: string;
  shop: string;
  price: string;
  was: string;
  when: string;
}) {
  const load = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  const [photo, mark] = await Promise.all([load(d.photo), load("/mark.svg")]);
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1920;
  const g = c.getContext("2d")!,
    font = (weight: number, size: number) =>
      (g.font = `${weight} ${size}px "DM Sans Variable", sans-serif`);
  g.fillStyle = "#087c50";
  g.fillRect(0, 0, 1080, 1920);
  g.drawImage(mark, 90, 200, 110, 110);
  g.fillStyle = "white";
  font(800, 84);
  g.fillText("Yakala", 226, 285);
  g.beginPath();
  g.roundRect(90, 400, 900, 1180, 48);
  g.fill();
  g.save();
  g.beginPath();
  g.roundRect(90, 400, 900, 560, [48, 48, 0, 0]);
  g.clip();
  const scale = Math.max(900 / photo.width, 560 / photo.height),
    w = photo.width * scale,
    h = photo.height * scale;
  g.drawImage(photo, 540 - w / 2, 680 - h / 2, w, h);
  g.restore();
  /** Writes up to `rows` lines and returns where the next text can start. */
  const write = (text: string, y: number, size: number, rows: number) => {
    const lines = [""];
    for (const word of text.split(/\s+/)) {
      const longer = (lines.at(-1) + " " + word).trim();
      if (g.measureText(longer).width <= 780 || !lines.at(-1))
        lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    if (lines.length > rows) lines[rows - 1] += "…";
    lines
      .slice(0, rows)
      .forEach((line, i) => g.fillText(line, 150, y + i * size * 1.2, 780));
    return y + Math.min(rows, lines.length) * size * 1.2;
  };
  g.fillStyle = "#596860";
  font(600, 42);
  let y = write(d.shop, 1050, 42, 1);
  g.fillStyle = "#152e25";
  font(800, 66);
  y = write(d.title, y + 32, 66, 2);
  g.fillStyle = "#087c50";
  font(800, 108);
  g.fillText(d.price, 150, y + 72);
  const right = 150 + g.measureText(d.price).width + 36;
  g.fillStyle = "#596860";
  font(600, 54);
  g.fillText(d.was, right, y + 72);
  g.fillRect(right, y + 52, g.measureText(d.was).width, 5);
  font(600, 42);
  g.fillText(d.when, 150, y + 150, 780);
  g.fillStyle = "white";
  font(700, 46);
  g.textAlign = "center";
  g.fillText(location.host, 540, 1700, 900);
  const blob = await new Promise<Blob | null>((done) =>
    c.toBlob(done, "image/jpeg", 0.9),
  );
  if (!blob) throw Error("picture");
  return new File([blob], "yakala.jpg", { type: "image/jpeg" });
}

/** A square picture saying how much food was saved. */
export async function badge(d: { big: string; line: string; who?: string }) {
  const mark = new Image();
  await new Promise((resolve, reject) => {
    mark.onload = resolve;
    mark.onerror = reject;
    mark.src = "/mark.svg";
  });
  const c = document.createElement("canvas");
  c.width = c.height = 1080;
  const g = c.getContext("2d")!,
    write = (text: string, y: number, size: number, weight = 700) => {
      g.font = `${weight} ${size}px "DM Sans Variable", sans-serif`;
      g.fillText(text, 540, y, 860);
    };
  g.fillStyle = "#087c50";
  g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = "white";
  g.beginPath();
  g.roundRect(70, 70, 940, 940, 64);
  g.fill();
  g.drawImage(mark, 480, 150, 120, 120);
  g.textAlign = "center";
  g.fillStyle = "#087c50";
  write(d.big, 560, 210, 800);
  g.fillStyle = "#152e25";
  write(d.line, 670, 54);
  if (d.who) write(d.who, 780, 54, 800);
  g.fillStyle = "#596860";
  write("Yakala · " + location.host, 920, 36, 600);
  const blob = await new Promise<Blob | null>((done) =>
    c.toBlob(done, "image/jpeg", 0.92),
  );
  if (!blob) throw Error("picture");
  return new File([blob], "yakala-badge.jpg", { type: "image/jpeg" });
}
