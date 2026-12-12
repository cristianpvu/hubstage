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

 rapoarte platforme (PDF/XLS/captură/link) ─► extragere + verificări (a doua citire dacă nu se adună) ─► sales_lines ─► tablou, declarații, decont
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
  (auth)/                    login și înregistrare, cu un layout comun ca animația să nu repornească
proxy.ts                     trimite la /login cererile fără sesiune; sesiunea se verifică pe server (session.ts)
  evenimente/                lista: KPI, carduri cu afiș, filtre, căutare, tabelul celor trecute
  evenimente/nou             eveniment nou: culorile extrase din afiș, detalii, categorii, platforme (ciornă)
  evenimente/[id]/tablou     KPI, vânzări pe zile, harta sălii, platforme, „De rezolvat”, ultimele vânzări
  evenimente/[id]/rapoarte   adaugă (fișiere, captură lipită) în stânga, flux pe zile cu filtre, căutare și paginare;
                             organizatorul răspunde doar la o categorie nouă (ținută minte în meta.aliases)
  evenimente/[id]/declaratii împărțirea încasărilor, calendarul termenelor, tabelul cu proveniență sau gol
  evenimente/[id]/decont     așteptat vs. primit pe platforme, dovada, mailul de reclamație, viramentele
  evenimente/[id]/simulator  pragul de rentabilitate (client), cu cotele din reguli sau marcat „înainte de taxe”
  evenimente/[id]/chitanta   bonul pentru fani, story și postare, din reguli (gol dacă nu sunt verificate)
  evenimente/[id]/avize      pașii, în ordine, cu regula fiecărui aviz
  surse/                     registrul juridic: acte, reguli, verificare, asistent; tot el apare și în meniul unui eveniment (evenimente/[id]/surse)
  styles/app.css, login.css  stilurile comune din design
  styles/pages/*.css         CSS-ul fiecărui ecran din prototip, limitat la pagină (.pg-<ecran>)
  styles/posters.css         afișele generate din culoarea evenimentului
  api/legal/{ask,sync}       API pentru asistent și pentru cron
src/server/
  db.ts, schema.sql          baza de date (schema se aplică la pornire)
  seed.ts                    încarcă data/legal/*.json, sălile din data/venues.json + datele demo
  venues.ts                  săli cu loc numerotat: zone, locuri pe hartă (hărți de test, `npm run db:init`)
  demo.ts                    evenimentele, rapoartele și viramentele demo (deterministe, marcate demo)
  ai.ts                      clientul Claude, modelul, fallback-ul
  legal/text.ts              normalizare, hash, tăiere pe articole, verificarea citatelor
  legal/portal-legislativ.ts clientul SOAP pentru legislatie.just.ro
  legal/sync.ts              sincronizarea + re-verificarea regulilor
  legal/rules.ts             resolveRule / verifyRule: singura cale prin care codul citește o regulă
  legal/propose.ts           AI-ul caută citatul pentru o regulă
  legal/ask.ts               asistentul juridic (RAG cu citate verificate)
  calc/declaratii.ts         calculul declarațiilor
  calc/sales.ts              vânzări pe zile, categorii, rapoarte (doar cele confirmate intră în calcule)
  calc/decont.ts             așteptat (brut − comisionul din contract) vs. primit, pe virament și platformă
  calc/termene.ts            termenele declarațiilor, din regulile de tip „termen” (sau gol)
  auth.ts, session.ts        conturi, parole, sesiuni
  calc/bilet.ts              un bilet desfăcut pe taxe, din regulile verificate (Chitanță, Simulator)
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
- [x] Toate ecranele din design portate în aplicație (design 1), pe datele din bază.
- [x] Rapoarte: upload (fișierul în `data/uploads/`, raport „de verificat”), confirmare / respingere de om.
- [ ] Rapoarte: extragerea cu Claude (structured outputs, prin `ai.ts`) în `sales_lines`, câmpurile nesigure în
      `uncertain`. Linkul public iaBilet ca sursă automată.
- [x] Decont: comisionul din contract vs. cel reținut, diferențele, emailul de reclamație (deschis în clientul de email).
- [ ] Decont: introducerea viramentelor primite (acum doar din seed) și a comisioanelor din contract în interfață.
- [ ] Eveniment nou: salvarea afișului încărcat (acum se folosește doar pentru culori) și pașii 2–4.
- [ ] Chitanță: exportul imaginilor și linkul public.
- [x] Conturi cu email și parolă (scrypt), sesiuni în baza de date, cookie httpOnly; regulile verificate poartă numele
      utilizatorului logat.
- [ ] Login cu Google, resetarea parolei.

**Comun:** orice cifră juridică nouă = o regulă în `data/legal/rules.json`, citită prin `resolveRule()`. Niciodată o
constantă în cod.

## Ce e simulat acum

- Evenimentele, rapoartele și viramentele demo (`src/server/demo.ts`, 7 evenimente; Best of Vienna: 3.084 bilete și
  700.600 lei din rapoartele confirmate, plus o captură Roticket cu o categorie nouă de potrivit și o diferență de comision la Entertix),
  marcate `demo` în `meta` / `extraction`.
- Toate regulile sunt `neverificat`; de aceea Declarații arată doar goluri. E comportamentul corect până la verificare.

## Ciclul juridic: cum rămân datele la zi

Rulează din oră în oră (timer systemd: `deploy/hubstage-legal.timer`, instalat cu `sudo bash deploy/install-legal-timer.sh`;
manual: `npm run legal:cycle`, sau butonul din `/surse`). Un singur ciclu odată (blocaj în bază). Pașii, în `src/server/legal/cycle.ts`:

1. **Sincronizare** (`sync.ts`): fiecare sursă scadentă e adusă din forma consolidată oficială a Portalului Legislativ.
   Cererile spre Portal trec printr-o coadă cu pauză minimă și reîncercări la 429/5xx (`politeFetch`). Un text nou care
   are mult mai puține articole sau e mult mai scurt e respins ca citire stricată. Diferențele pe articole ajung în jurnal.
2. **Modificări neconsolidate** (`freshness.ts`): pentru fiecare sursă căutăm actele care o modifică, intrate în vigoare
   după ultima consolidare; articolele atinse se citesc din titlu sau din text. Regulile de pe ele ies din calcule până
   la consolidare. Actele cu intrare în vigoare viitoare sunt doar semnalate. Deciziile CCR: dispozitivul, citit automat.
3. **Descoperire** (`discover.ts`, o dată pe zi): căutările din `data/legal/watch.json`; actele noi sunt clasificate de AI
   și validate în cod; cele relevante devin surse, iar obligațiile lor devin reguli neverificate.
4. **Verificare automată** (`autoverify.ts`): doi cititori independenți, citate literale, cifre scrise în citat (format
   românesc), acord pe valoare, trepte, domeniu; sursă la zi. Ce nu trece rămâne în coada echipei, cu motivul.
5. **Audit**: fiecare regulă verificată e recitită exact cum o citesc calculele; orice abatere o scoate din calcule.
6. **Contactele instituțiilor** (zilnic) și **depunerile** evenimentelor active.
7. **Harta acoperirii** (`coverage.ts`): fiecare sumă, termen, aviz, depunere și adresă pe care o vede organizatorul trebuie
   să aibă o sursă oficială adusă la zi și o regulă verificată. Golurile apar în `/surse` (doar echipa) și o dată în jurnal.
   În terminal: `npx tsx scripts/coverage.ts`. Regulile din coadă se reîncearcă la 1h, 2h, 4h, 8h, apoi zilnic.

**Starea verificată, înghețată în repo** (`data/legal/verificate.json`, generat cu `npm run legal:snapshot`). La `seed()`,
o regulă din snapshot intră „verificat” doar dacă sursa are exact același text (hash) și citatul apare literal în el;
`resolveRule()` reface verificarea citatului la fiecare citire. Un server nou pornește cu tot ce e verificat, fără AI.

**Ciclul se poate opri** cu `HUBSTAGE_LEGAL_CYCLE=off` în `.env.local` (serviciul systemd citește fișierul): pentru demo
datele rămân pe snapshot și nu se consumă AI. Repornire: scoți variabila (sau `npm run legal:cycle` manual).

**Organizatorul nu vede verificarea.** Golurile unei reguli apar la el ca „în pregătire” (mesaj neutru din `resolveRule`);
motivul exact, sursele și coada sunt doar în `/surse` (admin, `HUBSTAGE_ADMINS`). Calculele țin cont de profilul firmei
proprietare (ANAF: plătitor de TVA sau nu, forma juridică) și de tipul evenimentului (domeniul fiecărei reguli).

Jurnalul „Ce s-a schimbat” (`legal_changes`) și starea ultimului ciclu se văd în `/surse`.

**Taxe noi fără cod.** Declarațiile, Chitanța, Simulatorul și termenele citesc lista din reguli (`presentation.declaratie`).
O taxă nouă (adăugată în `data/legal/rules.json` sau descoperită automat) apare peste tot după verificare. Valorile
acceptate (`calc/taxe.ts`): procent (pe bază fără TVA / preț bilet / adăugat la preț), sumă fixă pe bilet, cote pe trepte
(pe tranșe sau pe total), domeniu de aplicare pe tip de eveniment; mai multe reguli pe aceeași declarație (ex. UCMR-ADA
spectacol / festival) → se alege cea care se aplică evenimentului.

**Surse cu structură specială** (în `data/legal/sources.json`, câmpul `locator`): `urmeaza_actul_aprobat` (legea care doar
aprobă un cod), `urmeaza: ["PROTOCOL","METODOLOGIE"]` (lanț de documente legate, ex. metodologiile ORDA), `titlu_contine`
(când același tip, număr și an au mai multe acte, ex. două „DECIZIE nr. 46/2020”). Actele descoperite folosesc adaptorul
`portal_link` (linkul exact de pe Portal).

Limite cunoscute: direcțiile de taxe locale sunt în `data/institutii/institutii.json` doar pentru București (6 sectoare)
și 9 municipii mari; pentru restul localităților harta acoperirii arată golul. Hotărârile consiliilor locale (cota efectivă a impozitului pe spectacole) nu sunt pe Portal; un act
„omnibus” care nu numește legea în titlu e prins doar de descoperire (pe cuvinte-cheie); când doi cititori nu sunt de
acord (ex. UCMR-ADA spectacol: intră și teatrul?), regula rămâne în coadă: e o ambiguitate reală, nu o eroare.


## Artiști, fani și rapoarte fără AI

- **Artiști** (`/evenimente/<id>/artisti`): cât primesc compozitorii (UCMR-ADA), interpreții (CREDIDAM) și producătorii
  (UPFR) din eveniment, pe platforme, cu termenul și starea raportului. Aceleași cifre ca în Declarații; rapoartele de
  calcul pentru toate trei pleacă din Depuneri (`data/legal/depuneri.json`). O declarație care nu se aplică tipului de
  eveniment („nu se aplică (concert)”) nu generează depunere.
- **Chitanța publică** (`/bilet/<id>/<token>`, fără cont): tokenul e o semnătură HMAC a evenimentului
  (`src/server/public-link.ts`, secret din `HUBSTAGE_SECRET` sau generat o dată în `kv`). Pagina apare doar când toate
  cotele sunt confirmate. Ține cont de statutul de TVA al firmei.
- **Rapoarte fără AI** (`readTabular` în `ingest/extract.ts`): Excel/CSV cu antet recunoscut (română, engleză, germană)
  se citesc direct în cod. AI-ul intră doar pentru PDF, imagini sau tabele nerecunoscute ori care nu trec verificările.
  Pentru orice fișier cu text (Excel/CSV/link), fiecare cifră transcrisă trebuie să apară exact în fișier.

## Canale de vânzare și brokerul de ticketing (`src/server/channels.ts`, ecranul Canale)

Fără nicio dependență externă: orice canal se poate folosi și doar cu introducere manuală.
- **Canale**: platformele din catalog, platforme adăugate de organizator (doar numele; `platforms.owner_id`) și vânzarea
  proprie (`platforms.kind = 'proprie'`: casă de bilete, site propriu, la intrare, invitații). Pe canal: comisionul din
  contract și contactul (în `events.meta.contracts`).
- **Vânzări de mână**: un raport `source_kind = 'manual'`, confirmat, marcat „declarat de organizator”. Pentru multe
  rânduri, șablonul CSV (`/evenimente/<id>/canale/sablon`) se încarcă la Rapoarte și se citește fără AI.
- **Un mesaj către toate platformele** (tabelul `messages`): cererea de rapoarte pleacă o dată, către toate platformele
  evenimentului care au contact; în demo mesajul se păstrează, marcat „simulat”.
- **Broker** (`rfqs`, `offers`): un brief trimis deodată mai multor platforme; ofertele (notate de organizator sau, în
  demo, simulate și marcate ca atare) se compară; cea acceptată devine contractul evenimentului: comisionul intră în
  `meta.contracts` (verificat de Decont la fiecare plată), platforma intră în canale, contractul se generează ca PDF.

## Depuneri: platforma pregătește și trimite, organizatorul aprobă

Pentru fiecare eveniment, `/evenimente/[id]/depuneri` arată tot ce trebuie trimis, gata făcut (`src/server/filings/`):

- **Registrul obligațiilor** (`data/legal/depuneri.json`, date, nu cod): instituția, canalul (email / contabil / plată),
  când (înainte / după / lunar), declarația din care vine suma, regula de termen, semnătura cerută, documentele generate
  și cele pe care doar organizatorul le are (ex. scenariul ISU, întocmit de un specialist atestat).
- **Firma**: organizatorul dă doar CUI-ul; denumirea, sediul și TVA vin din registrul public ANAF (`company.ts`), cu
  cifra de control verificată local. Firma unui utilizator nu ajunge niciodată în documentele altuia.
- **Destinatarii** (`contacts.ts`, `data/institutii/`): citiți de pe paginile oficiale ale instituțiilor și acceptați doar
  dacă pagina e pe domeniul oficial, pasajul despre depunere apare literal pe pagină, iar emailul e în pasaj sau lângă
  el. Reverificați zilnic de ciclu; o schimbare de adresă apare în jurnal. Fără adresă verificată, nu se trimite.
- **Documente** PDF (diacritice, cu proveniența fiecărei cifre: lege, articol, citat) din vânzările confirmate și din
  regulile verificate. Fără vânzări confirmate sau cu o sumă necalculabilă, depunerea rămâne „lipsesc date”.
- **Trimitere** (`send.ts`): doar după „Aprobă și trimite”; Reply-To și CC la organizator; fără SMTP configurat
  (`SMTP_URL`, `MAIL_FROM`) rămâne „aprobat”, cu documentele de descărcat. Plățile nu pleacă din platformă: pregătim
  suma, beneficiarul și referința.

Ce cere legea și nu poate fi ocolit: semnătura e a reprezentantului legal (ISU cere semnătură electronică calificată;
următorul pas e integrarea unei semnături calificate la distanță, ex. certSIGN Paperless / Trans Sped, ca organizatorul
să semneze din platformă cu un cod); banii pleacă din contul firmei (inițiere de plată PSD2 printr-un furnizor licențiat);
D300 la ANAF cere un împuternicit cu certificat calificat (azi: situația merge la contabil).

## Monede

Orice sumă are o monedă (cod ISO 4217). Sumele în monede diferite nu se adună direct: rămân separate (`Money`, pe
monede) sau se convertesc explicit, la un curs cu zi și sursă, iar cursul folosit apare lângă cifră.

- **Unde stă moneda:** `sales_lines.currency` (fiecare rând de vânzare, cum l-a citit AI-ul din raport),
  `payouts.currency` (viramentul, în moneda contractului), `events.meta.currency` (moneda evenimentului: prețurile
  categoriilor și cifrele din Tablou), `meta.contracts[platformă].moneda` (în ce monedă virează platforma). Lipsă = RON.
- **Cursuri:** doar cursurile de referință BNR (`src/server/fx.ts`, tabelul `fx_rates`), aduse de `npm run fx:sync`
  (ultimele 10 zile + arhiva anilor cu vânzări în valută), la `db:init` și din cron. Ziua fără curs (weekend,
  sărbătoare) ia ultimul curs publicat, cel mult 7 zile în urmă; altfel conversia e un gol, nu o presupunere.
- **Citirea rapoartelor:** AI-ul transcrie moneda scrisă în raport; codul o normalizează (`src/money.ts`). Dacă
  raportul nu o scrie, se ia moneda contractului cu platforma, apoi a evenimentului; o monedă necunoscută blochează
  confirmarea. Prețul unei categorii se compară doar cu rânduri în aceeași monedă.
- **Tablou, Evenimente, Rapoarte:** în moneda evenimentului (portofoliul din Evenimente, în lei), fiecare zi de
  vânzare la cursul ei, cu sumele originale afișate alături.
- **Decont:** fiecare virament se verifică în moneda lui; vânzările din raport în altă monedă se convertesc la cursul
  din ziua viramentului. „De recuperat” se dă pe monede (cum se cere fiecărei platforme).
- **Declarații:** mereu în lei. Ziua cursului pentru vânzările în valută e o regulă legală (`curs.valutar.vanzari`,
  în `data/legal/rules.json`, neverificată până o confirmă ciclul juridic). Până atunci, un eveniment cu vânzări în
  valută are golul pe declarațiile calculate din încasări (cele pe bilet rămân), iar Depunerile nu pleacă.
- **Chitanță, Simulator:** în moneda evenimentului; sumele fixe pe bilet (în lei, din lege) se arată la cursul de azi.

## Bani (poziția de numerar) și rate

`src/server/calc/bani.ts` răspunde la „câți bani am acum și câți pot cheltui”. Vânzarea nu e bani în cont:
- **Unde sunt banii:** vândut = în cont + la platforme (nevirați) + la cumpărători (rate) + comisioane.
  - *În cont* = viramentele confirmate din Decont, avansurile din contract (`meta.contracts[pid].avans`) și vânzarea proprie.
  - *La platforme* = ce ți se cuvine minus ce ai primit.
- **Poți cheltui** = în cont − taxele și drepturile încă neplătite (Declarații minus plățile din Depuneri) − rezerva pentru retururi (`meta.rezerva_retur`, în %).
- **Prognoza contului:** soldul pe săptămâni, până la 45 de zile după eveniment.
  - Intrări: viramentele programate, decontul final la `plata_zile` după eveniment și ratele ajustate cu rata de neplată observată.
  - Ieșiri: fiecare declarație la termenul ei.
  - Arată săptămâna în care contul ar trece pe minus.
- **Rate** (`installment_plans`):
  - Contează cine finanțează. La ratele proprii (modelul Untold/iaBilet, Beach Please, Electric Castle) organizatorul primește banii pe măsură ce plătește cumpărătorul și poartă riscul de neplată; biletul se activează doar după ultima rată.
  - Prin BNPL sau rate pe card, finanțatorul plătește tot de la început.
  - Ecranul arată ce mai e de încasat, ratele întârziate (cu numărul comenzii, fără date personale), planurile anulate și biletele inactive la intrare.
- Termenii de plată ai platformelor sunt termeni comerciali din contract, nu reguli legale. Lipsa lor se afișează, nu se presupune în tăcere.
- Pagina Evenimente arată „Bani acum”, însumat pe toate evenimentele care încă au bani în mișcare.

## Eveniment nou din orice: citire, formular adaptat, anunț către toți

- **Pornește de la orice** (`src/server/intake.ts`): un email, un mesaj, un brief, un afiș sau un contract (text, PDF, imagine).
  - Întâi citirea deterministă, fără rețea: date în format RO/EN, ore, prețuri cu monedă, capacitate, platformele din catalog, orașe, tipul evenimentului, CUI, organizator, artiști.
  - AI-ul (prin `ai.ts`, când e disponibil) completează doar golurile și doar cu un citat găsit în text.
  - Fiecare câmp completat are lângă el „din text”, iar la hover se vede bucata din care l-am luat. Ce lipsește apare „lipsă”; nu ghicim nimic.
- **Formular adaptat** după tip, țară, aer liber și intrare liberă:
  - la intrare liberă, fără categorii de bilete;
  - în altă țară, moneda țării, iar obligațiile apar „în pregătire” până avem pachetul țării.
- **Ce face HubStage pentru eveniment** (`src/server/intake-plan.ts`): checklist-ul se calculează din reguli (declarații, avize) și din `permitsFor`, fără nicio valoare legală în cod. O regulă neverificată apare „în pregătire”.
- **Anunță pe toată lumea** (`/evenimente/[id]/anunta`, `src/server/announce.ts`): după creare, mesaje gata scrise și editabile către fiecare platformă (configurare, acces la rapoarte, contract și termen de plată), contabil, locație și parteneri, trimise într-o singură acțiune.
  - Mesajele se salvează în `messages` (kind `anunt_eveniment`) ca simulate.
  - Adresele noi se salvează în `meta.contracts[pid].email`.
  - Integrarea declarată se salvează în `meta.integrari`: linkul public de raport, iar din cheia API doar ultimele 4 caractere. Cheia nu se folosește.
- **Adresa de evenimente** (`/evenimente/nou/inbox`): fiecare organizator are `evenimente+<hmac>@hubstage.example`. Un email redirecționat (în demo: lipit) devine ciornă prin același cititor (`src/server/intake-draft.ts`). E nevoie de nume și dată găsite în text; textul sursă se păstrează în `meta.intake`.

## Marketing: public, segmente, newsletter, tracking

Totul e la noi și nu depinde de niciun serviciu extern (`src/server/marketing.ts`, ecranele `/marketing` și tab-ul Marketing al evenimentului):
- **Public** (`contacts`, `contact_orders`). Se importă exportul de cumpărători al oricărei platforme (CSV/XLSX):
  - coloanele se recunosc automat după antete RO/EN/DE (email, nume, oraș, consimțământ, comandă, categorie, bilete, sumă, dată, utm_*, cod promo); maparea se poate corecta înainte de import (`audience_imports`, previzualizare → import);
  - un contact = un email normalizat per organizator (`owner_id`; 0 = date demo vizibile tuturor), unit peste platforme;
  - consimțământul dat o dată nu îl retrage alt export; o comandă reimportată (același nr.) nu se dublează.
- **Segmente**: evenimentul la care au cumpărat, „n-au încă bilet la” (cross-sell), platforma, orașul, categoria, sursa, suma cheltuită, numărul de evenimente, recența și consimțământul. Mărimea se calculează în timp real; segmentele se pot salva.
- **Newsletter** (`campaigns`):
  - pleacă doar către contactele cu consimțământ din segment; cei excluși se numără;
  - câmpuri {prenume} {eveniment} {link}; trimiterea e simulată (`simulated = 1`, plus un rând în `messages` pentru eveniment);
  - linkul din mesaj devine automat un link de tracking cu sursa `newsletter`.
- **Linkuri de tracking** (`tracking_links`, `link_clicks`):
  - `/l/<cod>` e public, numără clicul (ora și site-ul de proveniență, fără IP) și redirecționează la pagina de bilete a oricărei platforme, cu UTM-urile adăugate;
  - platforma raportează vânzarea pe sursa corectă, iar exportul ei o aduce înapoi în atribuire.
- **Atribuire**:
  - comenzile importate (utm_source/utm_campaign) unite cu clicurile pe linkurile cu aceeași campanie;
  - pe fiecare sursă: conversie, venit pe clic și, cu bugetul introdus, ROAS și cost pe bilet;
  - codurile promo sunt separate, iar comenzile fără sursă se arată ca procent.
- **Pixeli** (kv `marketing.pixels.<user>`): GA4, Meta, TikTok și Google Ads, introduse o singură dată și validate ca format.
  - Lista „lipește aceleași ID-uri în fiecare platformă” e formulată generic: nu inventăm meniurile platformelor.
  - Fragmentul `<head>` pentru site-ul propriu conține doar pixelii configurați.
- **Demo**: `src/server/marketing-demo.ts` creează 400 de persoane fictive (@example.com), comenzi pe evenimentele demo (unele pe două platforme), linkuri cu clicuri, două segmente și o campanie. Rulează o singură dată, în tranzacția seed-ului.

## Internațional: jurisdicții și artiști străini

Un eveniment are o țară (`events.country`, cod ISO, implicit RO). Obligațiile fiecărei țări vin din pachetele din
`data/legal/jurisdictii/<cc>.json` (RO, EU, HU, BG, PL, DE, AT, GB, MD): surse oficiale și obligații (TVA pe
bilete, taxe locale, drepturi de autor, impozitul artiștilor nerezidenți, termene), încărcate de `seedPacks()` ca
reguli cu `jurisdiction` și `domain = 'international'`. Valorile sunt `null`: o obligație intră în calcule doar
verificată pe citatul literal din sursa oficială, ca orice regulă. Sursele din pachete sunt doar linkurile oficiale
deschise efectiv în cercetare; o obligație fără sursă arată „în pregătire” până o găsim.

- **Ciclul juridic** (`jurisdiction-scope.ts`) sincronizează și verifică doar RO plus țările activate
  (`kv legal.jurisdictii`), cu UE dacă vreuna e stat membru. O țară se activează din ecranul Internațional
  („Pregătește acum”, `prepareJurisdiction`). Cu `HUBSTAGE_LEGAL_CYCLE=off` sau AI-ul în pauză, cererea doar se
  programează pentru următoarea rulare.
- **Eveniment în altă țară:** Declarațiile românești sunt goale (`report.country`), iar Depunerile românești nu se
  generează. Obligațiile țării și regulile UE apar în Internațional.
- **Artiști străini** (`artist_engagements`, `calc/artisti-straini.ts`):
  - Impozitul reținut la sursă se calculează în țara spectacolului.
  - În România, regula depinde de certificatul de rezidență (prezent în ziua plății) și de forma artistului:
    `ro.artisti-straini.pf` / `.firma` / `.fara-certificat`. Altundeva: `<cc>.artisti-straini.cota`, plus pragul pe
    reprezentație, dacă țara are unul.
  - Onorariul în valută trece în moneda țării la cursul BNR din ziua plății (`fx.ts`). Pentru alte țări cursul e
    încrucișat prin leu și marcat ca orientativ.
  - Declarația impozitului reținut intră în planul de depuneri (`artisti-straini.impozit`): la contabil (D100)
    în România, la autoritatea țării în rest.

## Buget, scenarii legislative, asistent

- **Buget** (`src/server/calc/buget.ts`, tab Buget):
  - Profitul pe trei coloane: acum, la eveniment (prognoza din `insights.pace`) și la sală plină.
  - Intră singure: încasările, comisioanele, taxele (Declarații) și bugetele de reclamă (`tracking_links.spend`). Pe scenarii, taxele și comisioanele păstrează ponderea de acum.
  - Organizatorul adaugă costurile și alte venituri (`meta.buget`) și deal-ul cu artistul (fix / procent din încasările nete / garanție sau procent).
  - Pragul de rentabilitate se calculează pe datele reale. Decontul cu artistul se generează ca PDF (`/buget/decont-artist`).
  - Costurile neplătite și restul de plată către artist scad din „Poți cheltui” (Bani).
- **Dacă se schimbă legea** (`/simulator`, deschis din Declarații și Buget):
  - Scenariile sunt date (`data/legal/scenarii.json`): înlocuiesc valoarea unor reguli doar în calcul (`computeDeclarations(…, scenario)`).
  - Nu ating regulile verificate, declarațiile sau depunerile.
- **Asistentul** (`src/server/asistent.ts`, butonul din colț, pe orice pagină):
  - **„Despre pagina asta”:** din ghid (`data/ajutor/ghid.json`), fără AI.
  - **Întrebări despre platformă:** răspuns din ghid, cu citate verificate literal.
  - **Întrebări de lege și birocrație:** întâi, instant, regulile verificate potrivite (valoare, articol, citat, link oficial), apoi răspunsul din textele oficiale prin `legal/ask.ts`, cu fiecare citat verificat literal. Fără sursă, răspunsul e „nu găsesc”.

## Lansare (publicarea pe canale)

`src/server/publicare.ts`, afișat în `/evenimente/[id]/anunta` (secțiunea Lansare), deasupra mesajelor „Anunță pe toată lumea”.
- **Pachetul de listare:** o singură descriere (editată o dată, `meta.publicare.descriere`, plus vârsta minimă și deschiderea porților), variante pe lungimi (titlu 80, rezumat 160, standard 1000, completă 5000 de caractere), copiere și export JSON/CSV (`/anunta/listare`). Nu presupunem formularul exact al vreunei platforme.
- **Verificări înainte de publicare** (`prepublishChecks`, funcție pură): dată, locație, capacitate, prețuri, categorii ≤ capacitate, comision și termen de plată pe fiecare platformă, cote pe canale ≤ capacitate, descriere, afiș. Sunt de bun-simț, nu valori legale.
- **Stadiul pe canal:** cerută → configurată → live (cu linkul public de bilete) / respinsă, în `meta.publicare.canale`. La trecerea în live se creează automat un link de tracking HubStage (`createLink` din marketing). „Simulează răspunsurile” mută cererile în „configurată” (demo).
- **Cote pe canal** (`allocation`, funcție pură): vândut din cotă, ritmul pe 14 zile, estimarea până la eveniment; sugerează mutarea biletelor care ar rămâne nevândute la un canal lent către canalul care rămâne fără, rotunjit la 10.
- Tabloul are în „De rezolvat” canalele care nu sunt încă live.

## Brokerul v2 (Canale)

Ofertele platformelor au toate condițiile comerciale (tabela `offers`): comision, taxa pe bilet și cine o plătește,
plata (după eveniment / săptămânal / lunar + zile), rabat, avans și cum se recuperează, exclusivitate, durată,
reînnoire automată, cine face retururile și contestațiile, exportul cumpărătorilor, banii în cont separat.
`src/server/calc/broker.ts` le compară pe vânzările estimate ale evenimentului (`broker-event.ts`, din prognoza din
Tablou; fără vânzări, 80% din sală): **cost efectiv** = comision − rabat + taxa suportată de organizator + costul
așteptării banilor (valoare prezentă, cost al banilor editabil, implicit 15%/an) − valoarea avansului. Arată și prețul
plătit de fan, clauzele de risc (cu contraclauza de cerut), insigna „HubStage Fair Terms” și o recomandare explicată.
„Cere contraofertă” scrie emailul (simulat) cu clauzele de schimbat și cele mai bune condiții primite de la alții.
Oferta acceptată trece comisionul, termenul de plată și avansul în contractul evenimentului (Decont, Bani).
Sunt termeni comerciali, nu reguli legale: formulele și ipotezele stau în cod și se afișează lângă cifre.
