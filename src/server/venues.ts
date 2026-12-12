import { readFileSync } from "node:fs";
import path from "node:path";
import { getDb } from "./db.ts";

export type Zone = { name: string; rows: number; span: number; r0?: number; gap?: number };
export type Venue = { id: string; name: string; city: string; zones: Zone[] };
export type Seat = { x: number; y: number; zone: number; row: number };

const PITCH = 6.4;
const ROW = 7.2;

export function venuesFile(): Venue[] {
  return (JSON.parse(readFileSync(path.resolve("data/venues.json"), "utf8")) as { venues: Venue[] }).venues;
}

/** Locurile sălii, rând cu rând, pe arcuri în fața scenei (scena e jos, la y = 0). */
export function seatsOf(zones: Zone[]): Seat[] {
  const seats: Seat[] = [];
  let r = 0;
  zones.forEach((z, zi) => {
    r = zi === 0 ? z.r0 ?? 44 : r + (z.gap ?? 12);
    const span = (z.span * Math.PI) / 180;
    for (let row = 0; row < z.rows; row++, r += ROW) {
      const k = Math.max(2, Math.floor((r * span) / PITCH));
      for (let j = 0; j < k; j++) {
        const a = Math.PI / 2 + (j / (k - 1) - 0.5) * span;
        seats.push({ x: r * Math.cos(a), y: -r * Math.sin(a), zone: zi, row });
      }
    }
    r -= ROW;
  });
  return seats;
}

export function zoneCapacities(zones: Zone[]): { name: string; capacity: number }[] {
  const seats = seatsOf(zones);
  return zones.map((z, i) => ({ name: z.name, capacity: seats.filter((s) => s.zone === i).length }));
}

export type VenueRow = { id: string; name: string; city: string; capacity: number; zones: Zone[] };

export function listVenues(): VenueRow[] {
  return (getDb().prepare("SELECT id, name, city, capacity, layout FROM venues ORDER BY name").all() as { id: string; name: string; city: string; capacity: number; layout: string }[])
    .map(({ layout, ...v }) => ({ ...v, zones: JSON.parse(layout) as Zone[] }));
}

export function getVenue(id: string | null | undefined): VenueRow | undefined {
  return id ? listVenues().find((v) => v.id === id) : undefined;
}
