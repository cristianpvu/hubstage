import type { Metadata } from "next";
import "./styles/app.css";
import "./styles/posters.css";
import { AccentFavicon } from "@/components/AccentFavicon";

export const metadata: Metadata = {
  title: "HubStage",
  description: "Back-office-ul organizatorului de evenimente: vânzări, declarații, deconturi și avize, cu surse oficiale.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro">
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
