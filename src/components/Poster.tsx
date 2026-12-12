import type { EventRow } from "@/server/events";
import { metaOf } from "@/server/calc/sales";
import { dateRo } from "./format";

const MOTIFS = ["rings", "stars", "sun", "grid", "block"] as const;
const ART: Record<string, React.ReactNode> = {
  rings: <><i className="r1" /><i className="r2" /><i className="r3" /></>,
  stars: <><i className="s1" /><i className="s2" /><i className="s3" /></>,
  sun: <><i className="sun" /><i className="stp" /></>,
  grid: <><i className="grid" /><i className="beam" /></>,
  block: <i className="blk" />,
};

/** Afișul evenimentului: motivul din meta.poster (sau unul ales stabil după id), în culoarea evenimentului. */
export function Poster({ event }: { event: EventRow }) {
  const meta = metaOf(event);
  const motif = meta.poster && meta.poster in ART ? meta.poster : MOTIFS[[...event.id].reduce((a, c) => a + c.charCodeAt(0), 0) % MOTIFS.length];
  const words = event.name.split(" ");
  const half = Math.ceil(words.length / 2);
  return (
    <div className={`ps ps-${motif}`} style={{ ["--pa" as string]: event.accent }}>
      {ART[motif]}
      <small>{[event.venue, dateRo(event.starts_at).slice(0, 5)].filter(Boolean).join(" · ")}</small>
      <h3>{words.slice(0, half).join(" ")}<br />{words.slice(half).join(" ")}</h3>
      {meta.tagline ? <p>{meta.tagline}</p> : null}
    </div>
  );
}
