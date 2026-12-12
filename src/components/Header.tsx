import Link from "next/link";

export type EventPill = { id: string; name: string; meta: string; badges?: { decont?: number; rapoarte?: number } };

// Meniul unui eveniment; „Surse” apare doar acolo (și pe pagina Surse). „Avize” e ecranul nou față de prototip; restul sunt cele din design.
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

export function Header({ event, active, summary }: { event?: EventPill; active?: string; summary?: { title: string; meta: string } }) {
  return (
    <header>
      <Logo />
      <nav>
        {event
          ? TABS.map(([slug, label]) => {
              const badge = event.badges?.[slug as "decont" | "rapoarte"];
              return (
                <Link key={slug} href={`/evenimente/${event.id}/${slug}`} className={active === slug ? "on" : undefined}>
                  {label}{badge ? <em>{badge}</em> : null}
                </Link>
              );
            })
          : null}
        {event || active === "surse" ? (
          <Link href="/surse" className={active === "surse" ? "on" : undefined}>
            Surse
          </Link>
        ) : null}
      </nav>
      {event ? (
        <Link className="ev" href="/evenimente" title="Schimbă evenimentul">
          <b>{event.name}</b>
          {event.meta}
          <i>C</i>
        </Link>
      ) : summary ? (
        <Link className="ev" href="/evenimente">
          <b>{summary.title}</b>
          {summary.meta}
          <i>C</i>
        </Link>
      ) : null}
    </header>
  );
}
