import Link from "next/link";
import { listEvents, shortDate } from "@/server/events";
import { today } from "@/server/legal/rules";
import { currentUser, isAdmin } from "@/server/session";
import { AccountMenu } from "./AccountMenu";
import { EventSwitcher } from "./EventSwitcher";
import { t } from "@/i18n";
import { Asistent } from "./Asistent";
import { guide } from "@/server/asistent";

export type EventPill = { id: string; name: string; meta: string; badges?: { decont?: number; rapoarte?: number } };

// Meniul unui eveniment; „Surse” apare doar acolo (și pe pagina Surse generală). „Avize” e ecranul nou față de prototip; restul sunt cele din design.
const TABS = () => [
  // vânzări și bani
  ["tablou", t("Tablou", "Dashboard")], ["bani", t("Bani", "Cash")], ["buget", t("Buget", "Budget")], ["rapoarte", t("Rapoarte", "Reports")],
  ["canale", t("Canale", "Channels")], ["anunta", t("Lansare", "Launch")], ["decont", t("Decont", "Settlement")],
  // public
  ["marketing", t("Marketing", "Marketing")],
  // obligații
  ["declaratii", t("Declarații", "Taxes")], ["depuneri", t("Depuneri", "Filings")], ["artisti", t("Artiști", "Artists")], ["avize", t("Avize", "Permits")],
  ["international", t("Internațional", "International")],
] as const;
// Unde începe un grup nou în meniu (separator vizual).
const GROUP_START = new Set(["marketing", "declaratii"]);

export function Logo() {
  return (
    <Link href="/evenimente" className="logo">
      HUB<span className="st">STAGE</span>
    </Link>
  );
}

export async function Header({ event, active }: { event?: EventPill; active?: string }) {
  const user = await currentUser();
  return (
    <header>
      <Logo />
      <nav>
        {event
          ? TABS().map(([slug, label]) => {
              const badge = event.badges?.[slug as "decont" | "rapoarte"];
              return (
                <Link key={slug} href={`/evenimente/${event.id}/${slug}`} className={[active === slug ? "on" : "", GROUP_START.has(slug) ? "grp" : ""].join(" ").trim() || undefined}>
                  {label}{badge ? <em>{badge}</em> : null}
                </Link>
              );
            })
          : (
            <>
              <Link href="/evenimente" className={active === "evenimente" ? "on" : undefined}>{t("Evenimente", "Events")}</Link>
              <Link href="/platforme" className={active === "platforme" ? "on" : undefined}>{t("Platforme", "Platforms")}</Link>
              <Link href="/marketing" className={active === "marketing" ? "on" : undefined}>Marketing</Link>
            </>
          )}
        {isAdmin(user) && (event || active === "surse") ? (
          <Link href={event ? `/evenimente/${event.id}/surse` : "/surse"} className={active === "surse" ? "on" : undefined}>
            {t("Surse", "Sources")}
          </Link>
        ) : null}
      </nav>
      <div className="hd-r">
        <EventSwitcher
          current={event ? { id: event.id, name: event.name, meta: event.meta } : undefined}
          section={event ? active : undefined}
          events={listEvents(user?.id ?? null).map((e) => ({
            id: e.id, name: e.name,
            when: `${shortDate(e.starts_at)}${e.starts_at.slice(0, 4) !== today().slice(0, 4) ? ` ${e.starts_at.slice(0, 4)}` : ""}`,
            past: e.starts_at.slice(0, 10) < today(),
          }))}
        />
        {user ? <AccountMenu name={user.name} email={user.email} /> : null}
      </div>
      {user ? <Asistent guide={guide()} /> : null}
    </header>
  );
}
