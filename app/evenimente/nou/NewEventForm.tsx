"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { CURRENCIES, currencyName, unit } from "@/money";
import { createEvent } from "./actions";
import { t } from "@/i18n";
import { lei } from "@/components/format";
import { previewChecklist, readIntake } from "./intake-actions";
import type { Intake } from "@/server/intake";
import type { ChecklistItem } from "@/server/intake-plan";

const KINDS = (): [string, string][] => [["concert", "Concert / club / DJ"], ["festival", "Festival"], ["teatru", t("Teatru / stand-up / spectacol", "Theatre / stand-up / show")], ["film", t("Film / proiecție", "Film / screening")], ["conferinta", t("Conferință / workshop", "Conference / workshop")], ["sport", "Sport"]];
const COUNTRIES = (): [string, string][] => [["RO", t("România", "Romania")], ["MD", "Moldova"], ["HU", t("Ungaria", "Hungary")], ["BG", "Bulgaria"], ["RS", "Serbia"], ["PL", t("Polonia", "Poland")], ["AT", "Austria"], ["DE", t("Germania", "Germany")], ["GB", t("Marea Britanie", "United Kingdom")], ["CZ", t("Cehia", "Czechia")], ["IT", t("Italia", "Italy")], ["ES", t("Spania", "Spain")], ["FR", t("Franța", "France")], ["NL", t("Olanda", "Netherlands")], ["GR", t("Grecia", "Greece")]];
const COUNTRY_CUR: Record<string, string> = { RO: "RON", MD: "MDL", HU: "HUF", BG: "EUR", RS: "RSD", PL: "PLN", AT: "EUR", DE: "EUR", GB: "GBP", CZ: "CZK", IT: "EUR", ES: "EUR", FR: "EUR", NL: "EUR", GR: "EUR" };
const ST = (): Record<ChecklistItem["status"], [string, string]> => ({ da: ["ok", t("da", "yes")], nu: ["", t("nu", "no")], pregatire: ["warn", t("în pregătire", "being prepared")] });
const GROUP = (): Record<ChecklistItem["group"], string> => ({ declaratii: t("Declarații și taxe", "Declarations and taxes"), avize: t("Avize", "Permits"), rapoarte: t("Rapoarte și decont", "Reports and settlement"), tara: t("Țara evenimentului", "Event country") });

const DEF = "#7B5CFF";
const KIND = (): Record<string, string> => ({
  iabilet: t("link public", "public link"), eventim: t("rapoarte PDF", "PDF reports"), entertix: t("rapoarte XLS", "XLS reports"), roticket: t("capturi", "screenshots"),
});

const h2r = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const r2h = (c: number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
const lum = (h: string) => { const c = h2r(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const sat = (h: string) => { const [r, g, b] = h2r(h).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };
// Culoarea trebuie să se vadă pe fundalul închis și să țină text alb pe butoane.
const usable = (h: string) => contrast(h, "#120E16") >= 3 && contrast(h, "#FFFFFF") >= 2 && sat(h) > 0.25;

/** Culorile dominante dintr-o imagine (paleta e ordonată după cât din afiș acoperă), plus cea mai vie utilizabilă. */
function extract(img: HTMLImageElement): string[] {
  const cv = document.createElement("canvas"), S = 72;
  cv.width = cv.height = S;
  const cx = cv.getContext("2d")!;
  cx.drawImage(img, 0, 0, S, S);
  const d = cx.getImageData(0, 0, S, S).data;
  const buckets: Record<string, { n: number; r: number; g: number; b: number }> = {};
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const k = [d[i] >> 4, d[i + 1] >> 4, d[i + 2] >> 4].join(",");
    const b = (buckets[k] ??= { n: 0, r: 0, g: 0, b: 0 });
    b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2];
  }
  const cols = Object.values(buckets).sort((a, b) => b.n - a.n).map((b) => r2h([b.r / b.n, b.g / b.n, b.b / b.n]));
  const out: string[] = [];
  for (const c of cols) {
    const rc = h2r(c);
    if (out.every((o) => { const ro = h2r(o); return Math.hypot(rc[0] - ro[0], rc[1] - ro[1], rc[2] - ro[2]) > 60; })) out.push(c);
    if (out.length === 6) break;
  }
  const vivid = cols.slice(0, 200).filter(usable).sort((a, b) => sat(b) - sat(a))[0];
  if (vivid && !out.includes(vivid)) { out.pop(); out.unshift(vivid); }
  return out;
}

type Cat = { name: string; price: string; capacity: string };
export type VenueOption = { id: string; name: string; city: string; capacity: number; zones: { name: string; capacity: number }[] };
const num = (s: string) => Number(s.replace(/[^\d,]/g, "").replace(",", "."));

const ROWS = 8;

function PosterPlaceholder({ name }: { name: string }) {
  const word = name.trim() || t("Eveniment nou", "New event");
  return (
    <div className="ph-poster" aria-label={t("Afișul se generează din numele evenimentului", "The poster is generated from the event name")}>
      {Array.from({ length: ROWS }, (_, r) => (
        <div key={r} className={`ph-row${r % 2 ? " lite rev" : ""}`} style={{ animationDuration: `${30 + (r % 3) * 8}s`, marginLeft: `${-((r * 83) % 240)}px` }}>
          {Array.from({ length: 2 }, (_, half) => (
            <span key={half} aria-hidden={half === 1}>
              {Array.from({ length: 4 }, (_, i) => <b key={i}>{word}</b>)}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export function NewEventForm({ platforms, venues, countries = [{ code: "RO", name: "Romania" }] }: { platforms: { id: string; name: string }[]; venues: VenueOption[]; countries?: { code: string; name: string }[] }) {
  const [poster, setPoster] = useState<string | null>(null);
  const [palette, setPalette] = useState<string[]>([]);
  const [accent, setAccent] = useState(DEF);
  const [hexText, setHexText] = useState(DEF);
  const [f, setF] = useState({ name: "", venue: "", city: "", date: "", time: "", capacity: "", organizer: "" });
  const [open, setOpen] = useState(venues.length === 0);
  const [cats, setCats] = useState<Cat[]>(open ? [{ name: "", price: "", capacity: "" }] : []);
  const [venueId, setVenueId] = useState("");
  const venue = open ? undefined : venues.find((v) => v.id === venueId);
  const [plats, setPlats] = useState<string[]>(platforms.slice(0, 2).map((p) => p.id));
  const [extra, setExtra] = useState("");
  const [own, setOwn] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Moneda prețurilor din categorii (și a cifrelor din Tablou). Platformele pot vinde și în alte monede: rapoartele lor
  // își păstrează moneda și se convertesc la cursul BNR.
  const [currency, setCurrency] = useState<string>("RON");
  const u = unit(currency);
  const [busy, start] = useTransition();
  // Tipul și contextul: formularul cere doar ce contează pentru evenimentul ăsta.
  const [kind, setKind] = useState("concert");
  const [outdoor, setOutdoor] = useState(false);
  const [free, setFree] = useState(false);
  const [country, setCountry] = useState("RO");
  const [artists, setArtists] = useState("");
  const [cui, setCui] = useState("");
  // „Pornește de la orice”: textul lipit / fișierul și, pentru fiecare câmp completat din el, bucata de text sursă.
  const [itext, setItext] = useState("");
  const [ifile, setIfile] = useState<File | null>(null);
  const [src, setSrc] = useState<Record<string, string>>({});
  const [ran, setRan] = useState<Intake | null>(null);
  const [reading, startRead] = useTransition();
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      previewChecklist({ kind, outdoor, free, country, capacity: f.capacity ? num(f.capacity) : null, platforms: plats.length + (extra.trim() ? extra.split(",").filter((x) => x.trim()).length : 0), own })
        .then(setChecklist).catch(() => setChecklist([]));
    }, 250);
    return () => clearTimeout(t);
  }, [kind, outdoor, free, country, f.capacity, plats.length, extra, own]);

  // Culoarea aleasă se vede imediat în toată pagina; la plecare revine la cea implicită.
  useEffect(() => { document.documentElement.style.setProperty("--accent", accent); }, [accent]);
  useEffect(() => () => { document.documentElement.style.removeProperty("--accent"); }, []);

  const pick = (h: string, fromHex = false) => { h = h.toUpperCase(); setAccent(h); if (!fromHex) setHexText(h); };
  const rec = palette.find(usable) ?? null;
  const chooseVenue = (id: string) => {
    setVenueId(id);
    const v = venues.find((x) => x.id === id);
    if (v) setCats(v.zones.map((z) => ({ name: z.name, capacity: String(z.capacity), price: cats.find((c) => c.name === z.name)?.price ?? "" })));
  };
  const toggleOpen = (on: boolean) => {
    setOpen(on);
    setCats(on ? [{ name: "", price: "", capacity: "" }] : venue ? cats : []);
    if (!on && venueId) chooseVenue(venueId);
  };
  const filled = [f.name, venue ? venue.name : f.venue, venue ? venue.city : f.city, f.date, f.time, venue ? venue.capacity : f.capacity, f.organizer].filter(Boolean).length + (cats.some((x) => x.name && x.price) ? 1 : 0) + (plats.length ? 1 : 0);
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });

  const onFile = (file?: File) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { setPoster(url); const p = extract(img); setPalette(p); pick(p.find(usable) ?? DEF); };
    img.src = url;
  };

  const read = () => {
    setErr(null);
    startRead(async () => {
      const fd = new FormData();
      fd.set("text", itext);
      if (ifile) fd.set("file", ifile);
      const r = await readIntake(fd);
      if (!r.ok) { setErr(r.error); return; }
      const it = r.intake, s2: Record<string, string> = {};
      const nf = { ...f };
      const put = (k: keyof typeof f, v?: { value: string | number; from: string }) => { if (v) { nf[k] = String(v.value); s2[k] = v.from; } };
      put("name", it.name); put("date", it.date); put("time", it.time); put("organizer", it.organizer);
      if (it.venue || it.city || it.capacity) { toggleOpen(true); put("venue", it.venue); put("city", it.city); put("capacity", it.capacity); }
      setF(nf);
      if (it.kind) { setKind(it.kind.value); s2.kind = it.kind.from; }
      if (it.outdoor) { setOutdoor(true); s2.outdoor = it.outdoor.from; }
      if (it.free) { setFree(true); s2.free = it.free.from; }
      if (it.country) { setCountry(it.country.value); s2.country = it.country.from; }
      if (it.currency) { setCurrency(it.currency.value); s2.currency = it.currency.from; }
      else if (it.country && COUNTRY_CUR[it.country.value]) setCurrency(COUNTRY_CUR[it.country.value]);
      if (it.cui) { setCui(it.cui.value); s2.cui = it.cui.from; }
      if (it.artists.length) { setArtists(it.artists.map((a) => a.value).join(", ")); s2.artists = it.artists[0].from; }
      if (it.categories.length) { setCats(it.categories.map((c) => ({ name: c.name, price: String(c.price), capacity: c.capacity ? String(c.capacity) : "" }))); s2.categories = it.categories.map((c) => c.from).join(" · "); }
      if (it.platforms.length) { setPlats([...new Set(it.platforms.map((p) => p.value))]); s2.platforms = it.platforms.map((p) => p.from).join(" · "); }
      setSrc(s2);
      setRan(it);
    });
  };
  // Eticheta unui câmp: „din text” (cu bucata sursă la hover) sau „lipsă” dacă am citit ceva și câmpul a rămas gol.
  const tag = (k: string, filled: boolean) => !ran ? null : src[k] ? <em title={`„${src[k]}”`}>{ran.ai === "folosit" ? t("din document", "from document") : t("din text", "from text")}</em> : !filled ? <em className="miss">{t("lipsă", "missing")}</em> : null;

  const submit = () => {
    setErr(null);
    start(async () => {
      const res = await createEvent({
        name: f.name, date: f.date, time: f.time, organizer: f.organizer, accent,
        ...(open
          ? { venue: f.venue, city: f.city, capacity: f.capacity ? num(f.capacity) : undefined }
          : { venueId }),
        categories: cats.filter((x) => x.name.trim() && num(x.price) > 0).map((x) => ({ name: x.name.trim(), price: num(x.price), capacity: num(x.capacity) || 0 })),
        platforms: plats,
        currency,
        extra: extra.split(",").map((s) => s.trim()).filter(Boolean),
        own, kind, outdoor, free, country,
        artists: artists.split(",").map((s) => s.trim()).filter(Boolean),
        cui: cui.replace(/\D/g, ""),
        source: itext.trim() ? itext.trim().slice(0, 2000) : ifile ? `fișier: ${ifile.name}` : undefined,
      });
      if (res?.error) setErr(res.error);
    });
  };

  return (
    <>
      <div className="panel intake">
        <div className="ph2"><h3>{t("Pornește de la orice", "Start from anything")}</h3><div className="r"><span className="sub">{t("email, mesaj, brief, afiș sau contract", "email, message, brief, poster or contract")}</span></div></div>
        <div className="intake-row">
          <textarea className="in" rows={4} placeholder={t("Lipește aici emailul de la sală, brief-ul sau anunțul. Ex.: „Festival open-air la Cluj, 3 iulie 2027, 18:00, capacitate 5000, abonament 290 lei, o zi 150 lei, vindem pe iaBilet”", "Paste the venue email, the brief or the announcement here. E.g. “Open-air festival in Cluj, 3 July 2027, 18:00, capacity 5000, pass 290 lei, day ticket 150 lei, selling on iaBilet”")} value={itext} onChange={(e) => setItext(e.target.value)} aria-label={t("Text din care citim evenimentul", "Text to read the event from")} />
          <div className="intake-side">
            <label className="btn ghost" htmlFor="ifile">{ifile ? ifile.name.slice(0, 26) : t("Alege fișier", "Choose file")}</label>
            <input id="ifile" type="file" accept="application/pdf,image/*,.txt,.eml,.csv,.md" hidden onChange={(e) => setIfile(e.target.files?.[0] ?? null)} />
            <button type="button" className="btn" disabled={reading || (!itext.trim() && !ifile)} onClick={read}>{reading ? t("Citesc…", "Reading…") : t("Completează formularul", "Fill in the form")}</button>
            <Link className="sub" href="/evenimente/nou/inbox">{t("sau fă ciorna direct dintr-un email", "or make a draft straight from an email")}</Link>
          </div>
        </div>
        {ran ? (
          <div className="ai"><i>✓</i><span>
            <b>{t(`Am completat ${Object.keys(src).length} câmpuri.`, `Filled in ${Object.keys(src).length} fields.`)}</b> {t("Lângă fiecare scrie „din text”: treci cu mouse-ul ca să vezi bucata din care l-am luat. Ce scrie „lipsă” completezi tu; nu am ghicit nimic.", "Each one is marked “from text”: hover to see the passage it came from. Fill in what's marked “missing”; nothing was guessed.")}
            {ran.ai === "indisponibil" ? t(" (Citire fără AI: doar ce se recunoaște sigur din text.)", " (Read without AI: only what is certain from the text.)") : ""}
          </span></div>
        ) : null}
      </div>

      <div className="lay">
        <div>
          <label className="poster" htmlFor="file" style={{ cursor: "pointer", display: "block" }}>
            {poster ? <img src={poster} alt={t("Afișul încărcat", "Uploaded poster")} /> : (
              <PosterPlaceholder name={f.name} />
            )}
          </label>
          <div className="repl">
            <label className="btn ghost" htmlFor="file">{poster ? t("Încarcă alt afiș", "Upload another poster") : t("Alege afișul", "Choose a poster")}</label>
            <input id="file" type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
          {palette.length ? (
            <div className="ai"><i>✓</i><span><b>{t("Am citit culorile din afiș.", "Colours picked from the poster.")}</b> {t(`Am găsit ${palette.length} culori; cea recomandată se vede bine pe butoane.`, `Found ${palette.length} colours; the recommended one reads well on buttons.`)}</span></div>
          ) : null}
        </div>

        <div className="panel">
          <div className="ph2"><h3>{t("Culoarea evenimentului", "Event colour")}</h3><div className="r"><button type="button" className="chip" onClick={() => pick(DEF)}>{t("Implicit", "Default")}</button></div></div>
          {palette.length ? (
            <>
              <h4>{t("Găsite în afiș", "From the poster")}</h4>
              <div className="pal">
                {palette.map((col) => (
                  <button key={col} type="button" style={{ background: col }} title={usable(col) ? col : t(`${col} · prea deschisă sau prea închisă pentru butoane`, `${col} · too light or too dark for buttons`)}
                    disabled={!usable(col)} className={[col === rec ? "rec" : "", col === accent ? "on" : ""].join(" ")} aria-label={t(`Culoarea ${col}`, `Colour ${col}`)} onClick={() => pick(col)} />
                ))}
              </div>
            </>
          ) : <h4>{t("Încarcă afișul ca să-ți propunem culori din el.", "Upload the poster and we'll suggest colours from it.")}</h4>}
          <div className="custom" style={palette.length ? undefined : { marginTop: 8 }}>
            <input type="color" aria-label={t("Alege o culoare", "Pick a colour")} value={accent.toLowerCase()} onChange={(e) => pick(e.target.value)} />
            <input className="in hex" aria-label={t("Cod hex", "Hex code")} value={hexText} onChange={(e) => {
              setHexText(e.target.value);
              let v = e.target.value.trim(); if (!v.startsWith("#")) v = "#" + v;
              if (/^#[0-9a-f]{6}$/i.test(v)) pick(v, true);
            }} />
          </div>
          <h4 style={{ marginTop: 18 }}>{t("Previzualizare", "Preview")}</h4>
          <div className="prev">
            <div className="row"><span className="navl">{t("Tablou", "Dashboard")}</span><span className="sub">{t("Rapoarte", "Reports")}</span><span className="sub" style={{ marginRight: "auto" }}>{t("Declarații", "Taxes")}</span><span className="btn" style={{ height: 28, fontSize: 12 }}>{t("Importă raport", "Import report")}</span></div>
            <div className="k"><span>{t("Încasat brut", "Gross sales")}</span><b>0 {u}</b></div>
            <div className="bars">{[30, 45, 38, 62, 100, 70, 76].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
            <div className="stubm"><div><small>{cats[0]?.name || "Early bird"}</small>{cats[0]?.price ? `${num(cats[0].price)} ${u}` : `180 ${u}`}</div><span>{t("SERIA A", "SERIES A")}</span></div>
          </div>
        </div>

        <div className="panel">
          <div className="ph2"><h3>{t("Detalii", "Details")}</h3><div className="r"><span className={`tag ${filled >= 7 ? "ok" : ""}`}>{t(`${filled} din 9 completate`, `${filled} of 9 filled in`)}</span></div></div>
          <div className="form">
            <div className="f w"><label htmlFor="n">{t("Numele evenimentului", "Event name")}{tag("name", !!f.name)}</label><input className="in" id="n" {...field("name")} /></div>
            <div className="f">
              <label htmlFor="k">{t("Tipul", "Type")}{tag("kind", true)}</label>
              <select className="in" id="k" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS().map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </div>
            <div className="f">
              <label htmlFor="ct">{t("Țara", "Country")}{tag("country", true)}</label>
              <select className="in" id="ct" value={country} onChange={(e) => { setCountry(e.target.value); if (!src.currency && COUNTRY_CUR[e.target.value]) setCurrency(COUNTRY_CUR[e.target.value]); }}>{COUNTRIES().map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </div>
            <label className="ga"><input type="checkbox" checked={outdoor} onChange={(e) => setOutdoor(e.target.checked)} />{t("În aer liber", "Outdoors")}</label>
            <label className="ga"><input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} />{t("Intrare liberă (fără bilete de vânzare)", "Free entry (no tickets for sale)")}</label>
            {open ? (
              <>
                <div className="f"><label htmlFor="s">{kind === "conferinta" || kind === "sport" || outdoor ? t("Locația", "Location") : t("Sală", "Venue")}{tag("venue", !!f.venue)}</label><input className="in" id="s" {...field("venue")} /></div>
                <div className="f"><label htmlFor="o">{t("Oraș", "City")}{tag("city", !!f.city)}</label><input className="in" id="o" {...field("city")} /></div>
              </>
            ) : (
              <>
                <div className="f">
                  <label htmlFor="s">{t("Sală", "Venue")}</label>
                  <select className="in" id="s" value={venueId} onChange={(e) => chooseVenue(e.target.value)}>
                    <option value="" disabled>{t("Alege sala", "Choose a venue")}</option>
                    {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
                <div className="f"><label htmlFor="o">{t("Oraș", "City")}</label><input className="in" id="o" value={venue?.city ?? ""} readOnly tabIndex={-1} /></div>
              </>
            )}
            {venues.length ? (
              <label className="ga">
                <input type="checkbox" checked={open} onChange={(e) => toggleOpen(e.target.checked)} />
                {t("Fără loc numerotat", "General admission (no seat numbers)")}
              </label>
            ) : null}
            <div className="f"><label htmlFor="d">{t("Data", "Date")}{tag("date", !!f.date)}</label><input className="in" id="d" type="date" {...field("date")} /></div>
            <div className="f"><label htmlFor="h">{t("Ora", "Time")}{tag("time", !!f.time)}</label><input className="in" id="h" type="time" {...field("time")} /></div>
            <div className="f"><label htmlFor="c">{t("Capacitate", "Capacity")}{tag("capacity", !!f.capacity || !open)}</label>{open ? <input className="in" id="c" inputMode="numeric" {...field("capacity")} /> : <input className="in" id="c" value={venue ? lei(venue.capacity) : ""} readOnly tabIndex={-1} />}</div>
            <div className="f"><label htmlFor="org">{t("Organizator", "Organizer")}{tag("organizer", !!f.organizer)}</label><input className="in" id="org" {...field("organizer")} /></div>
            <div className="f"><label htmlFor="cui">{t("CUI (opțional)", "Company tax ID (optional)")}{tag("cui", true)}</label><input className="in" id="cui" inputMode="numeric" value={cui} onChange={(e) => setCui(e.target.value)} /></div>
            <div className="f w"><label htmlFor="ar">{t("Artiști / invitați (opțional, cu virgulă)", "Artists / guests (optional, comma-separated)")}{tag("artists", true)}</label><input className="in" id="ar" value={artists} onChange={(e) => setArtists(e.target.value)} /></div>
            <div className="f">
              <label htmlFor="cur">{t("Moneda", "Currency")}{tag("currency", true)}</label>
              <select className="in" id="cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c} · {currencyName(c)}</option>)}
              </select>
            </div>
            {free ? null : <div className="cat">
              <label style={{ marginBottom: 6 }}>{t("Categorii de bilete", "Ticket categories")}{tag("categories", cats.some((x) => !!x.name && !!x.price))}</label>
              {!open ? cats.map((x, i) => (
                <div className="r" key={x.name}>
                  <input className="in" aria-label={t("Categorie", "Category")} value={x.name} readOnly tabIndex={-1} />
                  <input className="in" placeholder={t(`Preț, ${u}`, `Price, ${u}`)} aria-label={t(`Preț ${x.name}`, `Price ${x.name}`)} inputMode="decimal" value={x.price} onChange={(e) => setCats(cats.map((y, j) => (j === i ? { ...y, price: e.target.value } : y)))} />
                  <input className="in" aria-label={t("Locuri", "Seats")} value={t(`${lei(Number(x.capacity))} locuri`, `${lei(Number(x.capacity))} seats`)} readOnly tabIndex={-1} />
                  <span />
                </div>
              )) : cats.map((x, i) => (
                <div className="r" key={i}>
                  <input className="in" placeholder={t("Categorie", "Category")} aria-label={t("Categorie", "Category")} value={x.name} onChange={(e) => setCats(cats.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
                  <input className="in" placeholder={t(`Preț, ${u}`, `Price, ${u}`)} aria-label={t("Preț", "Price")} inputMode="decimal" value={x.price} onChange={(e) => setCats(cats.map((y, j) => (j === i ? { ...y, price: e.target.value } : y)))} />
                  <input className="in" placeholder={t("Bilete", "Tickets")} aria-label={t("Număr bilete", "Number of tickets")} inputMode="numeric" value={x.capacity} onChange={(e) => setCats(cats.map((y, j) => (j === i ? { ...y, capacity: e.target.value } : y)))} />
                  <button type="button" className="more" aria-label={t("Șterge categoria", "Remove category")} onClick={() => setCats(cats.length > 1 ? cats.filter((_, j) => j !== i) : [{ name: "", price: "", capacity: "" }])}>×</button>
                </div>
              ))}
              {open ? <button type="button" className="addl" onClick={() => setCats([...cats, { name: "", price: "", capacity: "" }])}>{t("+ Adaugă categorie", "+ Add category")}</button> : null}
            </div>}
            <div className="f w"><label>{free ? t("Unde se fac înscrierile (opțional)", "Where people register (optional)") : t("Unde vinzi biletele", "Where you sell tickets")}{tag("platforms", plats.length > 0)}</label></div>
            <div className="plats">
              {platforms.map((p) => (
                <label key={p.id} className="pk">
                  <input type="checkbox" checked={plats.includes(p.id)} onChange={(e) => setPlats(e.target.checked ? [...plats, p.id] : plats.filter((x) => x !== p.id))} />
                  {p.name}<span>{KIND()[p.id] ?? ""}</span>
                </label>
              ))}
              <label className="pk">
                <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />
                {t("Vând și singur", "I also sell directly")}<span>{t("casă de bilete, site, la intrare", "box office, website, at the door")}</span>
              </label>
            </div>
            <div className="f w">
              <input className="in" placeholder={t("Altă platformă? Scrie numele (mai multe, cu virgulă)", "Another platform? Type its name (separate several with commas)")} aria-label={t("Alte platforme", "Other platforms")} value={extra} onChange={(e) => setExtra(e.target.value)} />
            </div>
          </div>
        </div>
      </div>

      {checklist.length ? (
        <div className="panel checklist">
          <div className="ph2"><h3>{t("Ce face HubStage pentru evenimentul ăsta", "What HubStage does for this event")}</h3><div className="r"><span className="sub">{t("se schimbă după tip, țară, aer liber și intrare liberă", "changes with type, country, outdoors and free entry")}</span></div></div>
          <div className="cl-grid">
            {(Object.keys(GROUP()) as ChecklistItem["group"][]).filter((g) => checklist.some((c) => c.group === g)).map((g) => (
              <div key={g}>
                <h4>{GROUP()[g]}</h4>
                {checklist.filter((c) => c.group === g).map((c, i) => (
                  <div key={i} className={`cl ${c.status}`}><span className={`tag ${ST()[c.status][0]}`}>{ST()[c.status][1]}</span><div><b>{c.name}</b><span>{c.note}</span></div></div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="bar">
        <span className="sub" role={err ? "alert" : undefined} style={err ? { color: "var(--bad)" } : undefined}>{err ?? t("Evenimentul se salvează ca ciornă. Apoi anunți platformele, contabilul și sala dintr-un singur ecran.", "The event is saved as a draft. Then you notify the platforms, your accountant and the venue from one screen.")}</span>
        <Link className="btn ghost" href="/evenimente">{t("Renunță", "Cancel")}</Link>
        <button type="button" className="btn" disabled={busy} onClick={submit}>{busy ? t("Se salvează…", "Saving…") : t("Creează evenimentul", "Create event")}</button>
      </div>
    </>
  );
}
