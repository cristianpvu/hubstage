# HubStage: arhitectura

HubStage e back-office-ul organizatorului de evenimente din România: vânzările de pe toate platformele de ticketing
într-un loc, declarațiile și taxele calculate din ele, deconturile verificate, avizele necesare. Tot ce e juridic
(cote, termene, avize) e legat de textul oficial în vigoare și se actualizează singur când se schimbă legea.

## Principiul care nu se negociază

**Nicio cifră, termen sau obligație nu ajunge la organizator fără sursă oficială, versiunea acelei surse și un om
care a verificat-o. Ce nu are asta apare ca gol vizibil, cu motivul: `[de completat: ...]`.**

Nu putem promite „100% corect” despre lege. Putem garanta altceva, verificabil: orice afirmație din aplicație poate fi
urmărită până la un citat exact dintr-un act oficial în vigoare, iar când actul se schimbă, ce depindea de el iese din
calcule până îl reverifică cineva. Același principiu ca la tema BlueberryX (decizii cu sursă, autor și dată, care expiră
când se schimbă datele pe care au fost luate).

## Cum stă în picioare

```
 Portal Legislativ (SOAP)  ─┐
 pagini oficiale (http)    ─┼─► sync ─► legal_source_versions ─► legal_chunks + FTS5
 texte aduse de mână       ─┘     │         (istoric, hash)          (pe articole)
                                  │                                     │
                                  ▼                                     ▼
                         re-verifică regulile              asistentul juridic (Claude + citations)
                         (citatul mai există?)             răspunde DOAR din articole, citat verificat literal
                                  │
                                  ▼
 rules (date, nu cod) ── status: neverificat → propus (AI, citat literal) → verificat (om) → de_reverificat (lege schimbată)
        │
        ├─► calc/declaratii  (sume DOAR din reguli verificate, cu proveniență; altfel gol)
        ├─► permits          (avize „obligatoriu” doar pe regulă verificată; altfel „de confirmat”)
        └─► (simulator, chitanță, decont: aceleași reguli)

 rapoarte platforme (PDF/XLS/captură/link) ─► extragere ─► sales_lines (confirmate de om) ─► tablou, declarații, decont
```

### Straturile de siguranță la partea juridică

1. **Sursa e oficială și versionată.** `legal_sources` e registrul; `legal_source_versions` păstrează fiecare text
   diferit (sha256 pe text normalizat). Linkul oficial vine de la Portal, nu e scris de noi.
2. **Regulile sunt date, cu citat.** O regulă verificată are: sursă, articol, citatul exact, versiunea pe care s-a
   verificat, cine și când. `verifyRule()` refuză un citat care nu apare literal în textul curent.
3. **AI-ul propune, omul decide.** `proposeRule()` caută citatul; propunerea intră doar dacă citatul e literal în sursă,
   și rămâne „propus” până la confirmare. AI-ul nu poate marca nimic „verificat”.
4. **Legea se schimbă → regula se reverifică singură.** La o versiune nouă, fiecare regulă e re-verificată: citatul
   încă există literal → rămâne valabilă (cu notă în jurnal); nu mai există → `de_reverificat`, iese din calcule.
5. **Verificare la fiecare citire.** `resolveRule()` re-verifică la fiecare apel că citatul există în versiunea curentă.
6. **Asistentul nu răspunde din memorie.** Căutare FTS5 (termenul exact contează în legi) → Claude cu `citations`
   pe articole → fiecare citat verificat literal de noi. Un citat invalid respinge tot răspunsul; zero citate = „nu găsesc”.
7. **Totul rămâne în jurnal.** `legal_sync_runs`, `rule_events`, `legal_answers`: ce s-a schimbat, cine a confirmat,
   ce s-a răspuns și pe ce citate.

Ce NU face sistemul: nu interpretează legea în locul unui jurist și nu ține evidența hotărârilor locale (HCL) până nu
sunt adăugate ca surse. Impozitul pe spectacole, de exemplu, are cota efectivă stabilită de fiecare consiliu local:
până nu avem HCL-ul orașului ca sursă, declarația rămâne gol, nu se calculează pe cota maximă.

## Stack

| Ce | De ce |
|---|---|
| Next.js 16 (App Router) + TypeScript | un singur proiect pentru UI, server actions și API |
| SQLite prin `node:sqlite` (inclus în Node), cu FTS5 | zero infrastructură (fără Docker / Postgres); FTS5 cu `remove_diacritics` caută bine în română |
| Claude (`claude-opus-5`) prin `@anthropic-ai/sdk` | citations pe documente pentru asistent, structured outputs pentru propuneri și extragere |
| CSS-ul din design (`app/styles/app.css`) | aspectul rămâne identic cu prototipul; fără framework de CSS |

Dacă trecem pe Postgres mai târziu: schema e SQL simplu; FTS5 → `tsvector`, `datetime('now')` → `now()`.

## Structura

```
app/                         rutele Next.js
  evenimente/                lista de evenimente
  evenimente/[id]/tablou     KPI + platforme (parțial)
  evenimente/[id]/declaratii declarațiile, cu proveniență sau gol (gata ca schelet complet)
  evenimente/[id]/avize      checklist-ul de avize (schelet)
  evenimente/[id]/[sectiune] rapoarte / decont / simulator / chitanță: de construit
  surse/                     registrul juridic: acte, reguli, verificare, asistent
  api/legal/{ask,sync}       API pentru asistent și pentru cron
src/server/
  db.ts, schema.sql          baza de date (schema se aplică la pornire)
  seed.ts                    încarcă data/legal/*.json + evenimentul demo
  ai.ts                      clientul Claude, modelul, fallback-ul
  legal/text.ts              normalizare, hash, tăiere pe articole, verificarea citatelor
  legal/portal-legislativ.ts clientul SOAP pentru legislatie.just.ro
  legal/sync.ts              sincronizarea + re-verificarea regulilor
  legal/rules.ts             resolveRule / verifyRule: singura cale prin care codul citește o regulă
  legal/propose.ts           AI-ul caută citatul pentru o regulă
  legal/ask.ts               asistentul juridic (RAG cu citate verificate)
  calc/declaratii.ts         calculul declarațiilor
  permits.ts, events.ts
data/legal/                  sources.json, rules.json, permits.json (+ manual/ pentru texte fără API)
design/                      prototipul static și capturile: REFERINȚA vizuală (servit și la /prototip)
tests/                       testele motorului juridic
```

## Împărțirea pe două persoane

Modulele se ating doar prin `resolveRule()` și tabelele `sales_*`, deci se pot lucra în paralel fără conflicte.

**Persoana A: juridic și avize**
- [ ] Rulează `npm run legal:sync -- --all` de pe rețeaua voastră (din sandbox-ul nostru, Portalul a răspuns 403) și
      verifică textele aduse (lungime, articole).
- [ ] Adaugă sursele care lipsesc: metodologiile UCMR-ADA / CREDIDAM / UPFR (Monitorul Oficial, adaptor `manual` sau
      `http`), hotărârea de guvern cu categoriile supuse avizării ISU, HCL-urile pentru impozitul pe spectacole în
      orașele demo, normele de aplicare ale Legii 35/1994.
- [ ] `npm run legal:propose` și confirmarea regulilor în `/surse` (cu un om care chiar citește citatul).
- [ ] `applies_when` pe reguli (capacitate, aer liber, tip eveniment) și evaluarea lui în `permits.ts`.
- [ ] Termenele: reguli de tip `termen` → calendarul din Declarații și termenele de depunere din Avize.
- [ ] Ecranul Avize complet: dosar pe aviz, documente încărcate, status, cereri tip generate.
- [ ] Cron pentru `POST /api/legal/sync` și notificare când o regulă devine `de_reverificat`.

**Persoana B: vânzări, bani, ecranele din design**
- [ ] Rapoarte: upload (PDF / XLS / captură), extragere cu Claude (structured outputs) în `sales_lines`, câmpurile
      nesigure în `uncertain`, confirmare de om înainte de `status = confirmat`. Linkul public iaBilet ca sursă automată.
- [ ] Tablou complet după prototip: vânzări pe zile, harta sălii, „De rezolvat”, ultimele vânzări.
- [ ] Decont: comisionul din contract vs. cel reținut, diferențele, emailul de reclamație.
- [ ] Simulator și Chitanță, pe aceleași reguli verificate (nicio cotă scrisă în cod).
- [ ] Evenimente: „Eveniment nou” cu extragerea culorii din afiș (codul e în `design/design/eveniment-nou.html`).
- [ ] Login cu animația (`design/design/login.html`, `assets/login.js`) și autentificarea reală.

**Comun:** orice cifră juridică nouă = o regulă în `data/legal/rules.json`, citită prin `resolveRule()`. Niciodată o
constantă în cod.

## Ce e simulat acum

- Evenimentele și vânzările demo (Best of Vienna: 3.112 bilete, 762.440 lei, ca în prototip), marcate `demo` în `meta`.
- Toate regulile sunt `neverificat`; de aceea Declarații arată doar goluri. E comportamentul corect până la verificare.
- Autentificarea; numele verificatorului vine din formular.
