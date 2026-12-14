import "leaflet/dist/leaflet.css";
import "@fontsource-variable/dm-sans";
import "./style.css";
import { bootScript } from "../lib/install";
export const metadata = {
  title: "Yakala",
  description:
    "Last-chance deals and offers from Turkish shops near you in London.",
  icons: { icon: "/mark.svg", apple: "/apple.png" },
  appleWebApp: { title: "Yakala" },
};
export const viewport = { themeColor: "#087C50" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: bootScript(process.env.NEXT_PUBLIC_WORKER === "1"),
          }}
        />
        {/* With credentials, so it also loads on the private test site. */}
        <link
          rel="manifest"
          href="/manifest.webmanifest"
          crossOrigin="use-credentials"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
