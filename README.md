# HubStage

Back-office-ul organizatorului de evenimente din România: vânzările de bilete de pe iaBilet, Eventim, Entertix și
Roticket într-un singur loc, declarațiile (UCMR-ADA, CREDIDAM, UPFR, timbru muzical, impozit pe spectacole, Crucea
Roșie, TVA), deconturile platformelor, simulatorul de rentabilitate, chitanța publică și avizele, toate legate de
textul legal în vigoare.

Arhitectura, regulile de acuratețe și împărțirea muncii: [ARHITECTURA.md](ARHITECTURA.md). Designul: [design/](design/README.md).

## Pornire

Node 22.13 sau mai nou (folosim `node:sqlite`, inclus în Node). Fără Docker, fără bază de date de instalat.

```sh
npm install
cp .env.example .env.local      # pune ANTHROPIC_API_KEY (opțional: fără ea, AI-ul e oprit, restul merge)
npm run db:init                 # creează data/hubstage.db cu sursele, regulile, avizele și evenimentul demo
npm run legal:sync -- --all     # aduce textele oficiale de pe Portal Legislativ (legislatie.just.ro)
npm run dev                     # http://localhost:3000
```

## Comenzi

| Comandă | Ce face |
|---|---|
| `npm run legal:sync` | sincronizează sursele scadente; `-- --all` pe toate; `-- legea-35-1994` una anume |
| `npm run legal:propose` | AI-ul caută citatul oficial pentru regulile neverificate (le marchează „propus”) |
| `npm run legal:ask -- "întrebare"` | asistentul juridic din linia de comandă |
| `npm test` | testele motorului juridic (fără rețea) |
| `npm run typecheck` | verificarea tipurilor |

Confirmarea regulilor (din „propus” în „verificat”) o face un om, în aplicație, la `/surse`.

## Ecrane

`/evenimente` → alegi un eveniment → Tablou, Rapoarte, Declarații, Decont, Simulator, Chitanță, Avize. `/surse` e
registrul juridic: acte, versiuni, reguli, verificare și asistentul. Prototipul static e la `/prototip/login.html`.
