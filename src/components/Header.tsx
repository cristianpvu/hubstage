import Link from "next/link";
import { listEvents, shortDate } from "@/server/events";
import { today } from "@/server/legal/rules";
import { currentUser, isAdmin } from "@/server/session";
import { AccountMenu } from "./AccountMenu";
import { EventSwitcher } from "./EventSwitcher";
import { Asistent } from "./Asistent";
import { guide } from "@/server/asistent";

export type EventPill = { id: string; name: string; meta: string; badges?: { decont?: number; rapoarte?: number } };

// Meniul unui eveniment; „Surse” apare doar acolo (și pe pagina Surse generală). „Avize” e ecranul nou față de prototip; restul sunt cele din design.
const TABS = [
  // vânzări și bani
  ["tablou", "Tablou"], ["bani", "Bani"], ["buget", "Buget"], ["rapoarte", "Rapoarte"], ["canale", "Canale"], ["anunta", "Lansare"], ["decont", "Decont"],
  // public
  ["marketing", "Marketing"],
  // obligații
  ["declaratii", "Declarații"], ["depuneri", "Depuneri"], ["artisti", "Artiști"], ["avize", "Avize"], ["international", "Internațional"],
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
          ? TABS.map(([slug, label]) => {
              const badge = event.badges?.[slug as "decont" | "rapoarte"];
              return (
                <Link key={slug} href={`/evenimente/${event.id}/${slug}`} className={[active === slug ? "on" : "", GROUP_START.has(slug) ? "grp" : ""].join(" ").trim() || undefined}>
                  {label}{badge ? <em>{badge}</em> : null}
                </Link>
              );
            })
          : (
            <>
              <Link href="/evenimente" className={active === "evenimente" ? "on" : undefined}>Evenimente</Link>
              <Link href="/platforme" className={active === "platforme" ? "on" : undefined}>Platforme</Link>
              <Link href="/marketing" className={active === "marketing" ? "on" : undefined}>Marketing</Link>
            </>
          )}
        {isAdmin(user) && (event || active === "surse") ? (
          <Link href={event ? `/evenimente/${event.id}/surse` : "/surse"} className={active === "surse" ? "on" : undefined}>
            Surse
          </Link>
        ) : null}
      </nav>
      <div className="hd-r">
        <EventSwitcher
          current={event ? { id: event.id, name: event.name, meta: event.meta } : undefined}
          section={event ? active : undefined}
          events={listEvents().map((e) => ({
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
