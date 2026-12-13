import "leaflet/dist/leaflet.css";
import "@fontsource-variable/dm-sans";
import "./style.css";
export const metadata = {
  title: "Yakala",
  icons: { icon: "/mark.svg", apple: "/192.png" },
};
export const viewport = { themeColor: "#087C50" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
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
