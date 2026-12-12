import Link from "next/link";

export type EventPill = { id: string; name: string; meta: string };

// Meniul unui eveniment. „Avize” e ecranul nou față de prototip; restul sunt cele din design.
const TABS = [
  ["tablou", "Tablou"],
  ["rapoarte", "Rapoarte"],
  ["declaratii", "Declarații"],
  ["decont", "Decont"],
  ["simulator", "Simulator"],
  ["chitanta", "Chitanță"],
  ["avize", "Avize"],
] as const;

export function Logo() {
  return (
    <Link href="/evenimente" className="logo">
      HUB<span className="st">STAGE</span>
    </Link>
  );
}

export function Header({ event, active }: { event?: EventPill; active?: string }) {
  return (
    <header>
      <Logo />
      <nav>
        {event
          ? TABS.map(([slug, label]) => (
              <Link key={slug} href={`/evenimente/${event.id}/${slug}`} className={active === slug ? "on" : undefined}>
                {label}
              </Link>
            ))
          : null}
        <Link href="/surse" className={active === "surse" ? "on" : undefined}>
          Surse
        </Link>
      </nav>
      {event ? (
        <Link className="ev" href="/evenimente" title="Schimbă evenimentul">
          <b>{event.name}</b>
          {event.meta}
          <i>C</i>
        </Link>
      ) : null}
    </header>
  );
}
