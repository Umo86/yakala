import "leaflet/dist/leaflet.css";
import "@fontsource-variable/dm-sans";
import "./style.css";
export const metadata = {
  title: "Yakala",
  icons: { icon: "/mark.svg", apple: "/192.png" },
  manifest: "/manifest.webmanifest",
};
export const viewport = { themeColor: "#087C50" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
