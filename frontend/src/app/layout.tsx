import Session from "./Session";
import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "GlobalPulse | An atlas of human context",
  description:
    "Explore global health reports by region and country with clear source context.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Session>{children}</Session>
      </body>
    </html>
  );
}
