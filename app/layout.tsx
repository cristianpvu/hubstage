import type { Metadata } from "next";
import "./styles/app.css";
import "./styles/posters.css";
import { AccentFavicon } from "@/components/AccentFavicon";
import { lang, t } from "@/i18n";

export function generateMetadata(): Metadata {
  return {
    title: "HubStage",
    description: t(
      "Back-office-ul organizatorului de evenimente: vânzări, declarații, deconturi și avize, cu surse oficiale.",
      "The back office for event organizers: sales, tax returns, settlements and permits, backed by official sources.",
    ),
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={lang()}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@500;700;800;900&family=Figtree:wght@400;500;600;700&family=Courier+Prime&display=swap"
        />
      </head>
      <body>
        <AccentFavicon />
        {children}
      </body>
    </html>
  );
}
