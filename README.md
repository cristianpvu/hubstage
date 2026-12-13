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

## Server (demo comun)

https://hubstage.dinedroid.com (cu parolă). Rulează pe serverul DineDroid, în `/var/www/hubstage`, sub pm2 (`hubstage`,
portul 4200), cu un Node 26 separat în `~/.local/node-hubstage` (Node-ul de sistem rămâne 20, pentru DineDroid).
Baza de pe server e cea comună: acolo se confirmă regulile.

- Deploy după `git push`: `./scripts/deploy.sh`
- Sincronizarea legilor: deocamdată manuală (`npm run legal:sync` pe server, sau butonul din `/surse`). Crontab-ul
  userului `cristi` e blocat pe server; după deblocare: `17 * * * * /var/www/hubstage/scripts/cron-sync.sh >> ~/hubstage-sync.log 2>&1`
- Cheia Claude: `ANTHROPIC_API_KEY` în `/var/www/hubstage/.env.local` pe server, apoi `pm2 reload hubstage --update-env`

## HACKSTAGE 2026: biblioteci, date și AI folosite

Cerut de regulament (componente open-source, seturi de date, instrumente AI și ce parte e generată sau asistată de AI).

**Biblioteci open-source:** Next.js 16 și React 19 (MIT), TypeScript, zod (validare), exceljs (citirea rapoartelor
Excel), pdf-lib + @pdf-lib/fontkit și fonturile DejaVu (documente PDF), nodemailer (trimiterea emailurilor, oprită în
demo), tsx (rulare scripturi și teste), @anthropic-ai/sdk (apelurile către Claude). Baza de date e `node:sqlite`, inclusă
în Node. Graficele sunt SVG scris de mână, fără bibliotecă de grafice.

**Date:**
- Textele legilor de pe Portal Legislativ (legislatie.just.ro), aduse și verificate de aplicație.
- Registrul public ANAF (datele firmei după CUI) și cursurile de referință BNR.
- Paginile oficiale ale instituțiilor (adrese de depunere).
- Evenimentele, vânzările, clienții, ratele și contractele din demo sunt **fictive**, generate de `src/server/demo.ts`.
  Adresele de email demo sunt pe domenii rezervate (`.example`) și nu se trimite nimic real.

**Instrumente AI:**
- În produs: Claude (Anthropic) citește rapoartele care nu sunt tabele, caută și propune citatul oficial pentru
  reguli și răspunde la întrebări juridice. Orice citat e verificat literal în textul oficial înainte de a fi folosit,
  iar rapoartele Excel/CSV se citesc direct, fără AI.
- La dezvoltare: codul a fost scris de echipă cu asistența extinsă a Claude Code (Anthropic). Research-ul de piață și
  de reglementare a fost făcut cu agenți Claude, cu sursele păstrate.
- Video-ul de prezentare (`docs/prezentare/HubStage.mp4`): vocea e sintetică, generată cu ElevenLabs (vocea de
  catalog „Nick”, model Eleven v4), nu e clona vocii unei persoane reale; efectele sonore sunt generate tot cu
  ElevenLabs. Video-ul e marcat pe ecran „Voce generată cu AI”, conform Art. 9.2 din regulament și Regulamentului (UE)
  2024/1689. Muzica e de pe Mixkit (licența Mixkit Free).
- Nu generăm cu AI vocea, imaginea sau asemănarea unor persoane reale și nu folosim nume de artiști.
