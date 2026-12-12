-- HubStage: schema SQLite (node:sqlite, FTS5).
-- Principiul de bază, pentru tot ce e juridic: nicio cifră, termen sau cerință nu ajunge la organizator fără o sursă
-- oficială, o versiune a acelei surse și un om care a verificat-o. Ce nu are asta apare ca gol vizibil, cu motivul.

-- ───────────────────────── Surse oficiale ─────────────────────────

-- Registrul surselor: actele normative și paginile oficiale pe care ne bazăm (Portal Legislativ, ANAF, ORDA, ISU ...).
CREATE TABLE IF NOT EXISTS legal_sources (
  id            TEXT PRIMARY KEY,              -- ex. "legea-35-1994"
  title         TEXT NOT NULL,                 -- "Legea nr. 35/1994 privind timbrul literar, cinematografic ..."
  kind          TEXT NOT NULL,                 -- lege | oug | og | hg | ordin | metodologie | pagina
  issuer        TEXT,                          -- Parlamentul, Guvernul, ORDA, ANAF ...
  adapter       TEXT NOT NULL,                 -- cum o aducem: portal_legislativ | http | manual
  locator       TEXT NOT NULL,                 -- JSON: {"tip":"LEGE","numar":35,"an":1994} sau {"url":"..."}
  official_url  TEXT,                          -- link pe care orice om îl poate deschide ca să verifice
  topics        TEXT NOT NULL DEFAULT '[]',    -- JSON: ["timbre","declaratii"]
  check_every_h INTEGER NOT NULL DEFAULT 24,
  origin        TEXT,                          -- registru (data/legal) | descoperit (automat, cu link spre actul găsit)
  jurisdiction  TEXT NOT NULL DEFAULT 'RO',    -- RO | EU | HU | DE … (pachetele din data/legal/jurisdictii)
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Fiecare text adus de la sursă. Un text nou se salvează doar dacă diferă (hash), deci tabelul e istoricul modificărilor.
CREATE TABLE IF NOT EXISTS legal_source_versions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id     TEXT NOT NULL REFERENCES legal_sources(id),
  content_hash  TEXT NOT NULL,                 -- sha256 pe textul normalizat
  text          TEXT NOT NULL,                 -- textul consolidat, normalizat (spații, diacritice ș/ț corecte)
  in_force_from TEXT,                          -- data consolidării oficiale (Portal Legislativ, „forma la zi”)
  fetched_at    TEXT NOT NULL DEFAULT (datetime('now')),
  is_current    INTEGER NOT NULL DEFAULT 1,
  UNIQUE (source_id, content_hash)
);

-- Textul tăiat pe articole, pentru căutare și citare exactă.
CREATE TABLE IF NOT EXISTS legal_chunks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id    INTEGER NOT NULL REFERENCES legal_source_versions(id),
  source_id     TEXT NOT NULL,
  ref           TEXT NOT NULL,                 -- "art. 481" / "art. 1 alin. (2)" / "§3"
  text          TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS legal_chunks_fts USING fts5(
  text, ref UNINDEXED, source_id UNINDEXED, chunk_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);

-- Jurnalul sincronizărilor: ce s-a verificat, când, ce a ieșit. Pe ecranul „Surse” se vede tot.
CREATE TABLE IF NOT EXISTS legal_sync_runs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id     TEXT NOT NULL,
  started_at    TEXT NOT NULL DEFAULT (datetime('now')),
  outcome       TEXT NOT NULL,                 -- neschimbat | schimbat | nou | eroare
  detail        TEXT,                          -- mesajul de eroare sau rezumatul schimbării
  version_id    INTEGER
);

-- ───────────────────────── Reguli (date, nu cod) ─────────────────────────

-- O regulă = un fapt juridic folosit în calcule sau în checklist-uri: o cotă, un termen, o cerință.
-- Calculele citesc DOAR reguli cu status 'verificat' a căror sursă n-a mai fost modificată de la verificare.
CREATE TABLE IF NOT EXISTS rules (
  id            TEXT PRIMARY KEY,              -- ex. "timbru.muzical.cota"
  domain        TEXT NOT NULL,                 -- declaratii | avize | fiscalizare | consumator
  label         TEXT NOT NULL,                 -- "Timbrul muzical"
  kind          TEXT NOT NULL,                 -- cota | suma_fixa | termen | cerinta | prag
  value         TEXT,                          -- JSON: {"procent":5,"baza":"fara_tva"} / {"zi":25,"luna":"urmatoare"}
  applies_when  TEXT NOT NULL DEFAULT '{}',    -- JSON: condiții (tip eveniment, capacitate, în aer liber ...)
  source_id     TEXT REFERENCES legal_sources(id),
  source_ref    TEXT,                          -- "art. 3 alin. (1) lit. d)"
  quote         TEXT,                          -- citatul EXACT din sursă pe care se sprijină valoarea
  verified_on_version INTEGER REFERENCES legal_source_versions(id),
  status        TEXT NOT NULL DEFAULT 'neverificat',
                -- neverificat: scrisă de noi, încă nelegată de un citat
                -- propus:      AI-ul a găsit un citat care se potrivește literal; așteaptă un om
                -- verificat:   un om a confirmat valoarea pe citat, pe versiunea curentă a sursei
                -- de_reverificat: sursa s-a schimbat după verificare; regula iese din calcule până la o nouă verificare
  verified_by   TEXT,
  verified_at   TEXT,
  valid_from    TEXT,
  valid_to      TEXT,
  note          TEXT,
  verification  TEXT,                          -- JSON: cum a fost verificată (automat: pașii și modelele; manual: cine)
  presentation  TEXT,                          -- JSON: {"declaratie":"timbru-muzical","autoritate":"...","ordine":20}
  jurisdiction  TEXT NOT NULL DEFAULT 'RO',    -- unde se aplică: RO | EU | HU | DE … (vezi data/legal/jurisdictii)
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rule_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id       TEXT NOT NULL REFERENCES rules(id),
  at            TEXT NOT NULL DEFAULT (datetime('now')),
  actor         TEXT NOT NULL,                 -- "sync", "ai", sau numele omului
  action        TEXT NOT NULL,                 -- propus | verificat | respins | invalidat | editat
  detail        TEXT
);

-- ───────────────────────── Avize ─────────────────────────

-- Avizele / autorizațiile ca graf: ce trebuie, de la cine, în ce ordine, cu ce documente.
CREATE TABLE IF NOT EXISTS permit_types (
  id            TEXT PRIMARY KEY,              -- ex. "isu.aviz-securitate-incendiu"
  name          TEXT NOT NULL,
  authority     TEXT NOT NULL,                 -- ISU, primăria, IPJ / Jandarmeria, DSP ...
  rule_id       TEXT REFERENCES rules(id),     -- regula care spune CÂND e obligatoriu (cu sursa ei)
  depends_on    TEXT NOT NULL DEFAULT '[]',    -- JSON: alte permit_types care trebuie obținute înainte
  documents     TEXT NOT NULL DEFAULT '[]',    -- JSON: [{"nume":"...","rule_id":"..."}]
  lead_days     INTEGER,                       -- cu câte zile înainte se depune (tot dintr-o regulă, când există)
  lead_rule_id  TEXT REFERENCES rules(id)
);

-- ───────────────────────── Evenimente și vânzări ─────────────────────────

-- Săli cu loc numerotat: zonele (rânduri pe arcuri în fața scenei) din data/venues.json, încărcate de seed.
CREATE TABLE IF NOT EXISTS venues (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  city      TEXT NOT NULL,
  capacity  INTEGER NOT NULL,
  layout    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  venue         TEXT,
  city          TEXT,
  starts_at     TEXT NOT NULL,
  capacity      INTEGER,
  accent        TEXT NOT NULL DEFAULT '#7B5CFF',
  kind          TEXT NOT NULL DEFAULT 'concert', -- concert | festival | teatru | film | conferinta | sport
  outdoor       INTEGER NOT NULL DEFAULT 0,
  meta          TEXT NOT NULL DEFAULT '{}',
  venue_id      TEXT REFERENCES venues(id), -- NULL: fără loc numerotat
  country       TEXT NOT NULL DEFAULT 'RO'  -- țara în care are loc (ISO): alege pachetul de obligații
);

CREATE TABLE IF NOT EXISTS platforms (
  id            TEXT PRIMARY KEY,              -- iabilet | eventim | entertix | roticket
  name          TEXT NOT NULL,
  color         TEXT
);

-- Un raport încărcat (PDF / XLS / captură / link public). Rândurile extrase păstrează legătura cu el.
CREATE TABLE IF NOT EXISTS sales_reports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL REFERENCES events(id),
  platform_id   TEXT NOT NULL REFERENCES platforms(id),
  source_kind   TEXT NOT NULL,                 -- pdf | xls | captura | link
  file_path     TEXT,
  received_at   TEXT NOT NULL DEFAULT (datetime('now')),
  status        TEXT NOT NULL DEFAULT 'de_verificat', -- de_verificat | confirmat | respins
  extraction    TEXT                           -- JSON: ce a extras AI-ul + câmpurile nesigure
);

CREATE TABLE IF NOT EXISTS sales_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id     INTEGER NOT NULL REFERENCES sales_reports(id),
  event_id      TEXT NOT NULL,
  platform_id   TEXT NOT NULL,
  category      TEXT,
  unit_price    REAL,
  tickets       INTEGER NOT NULL,
  gross         REAL NOT NULL,
  commission    REAL,
  sold_on       TEXT,
  uncertain     TEXT NOT NULL DEFAULT '[]',    -- JSON: câmpurile pe care extragerea nu e sigură
  currency      TEXT NOT NULL DEFAULT 'RON'    -- moneda prețului, valorii și comisionului de pe rând (ISO 4217)
);

-- ───────────────────────── Asistentul juridic ─────────────────────────

-- Fiecare întrebare și răspuns, cu citatele și rezultatul verificării lor. Răspunsurile nu se șterg.
CREATE TABLE IF NOT EXISTS legal_answers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  asked_at      TEXT NOT NULL DEFAULT (datetime('now')),
  question      TEXT NOT NULL,
  event_id      TEXT,
  answer        TEXT,
  citations     TEXT NOT NULL DEFAULT '[]',    -- JSON: [{chunk_id, ref, source_id, cited_text, ok}]
  outcome       TEXT NOT NULL,                 -- raspuns | fara_surse | citat_invalid | eroare | fara_cheie
  model         TEXT,
  usage         TEXT
);

-- Banii primiți efectiv de la platforme (din extrasul bancar sau din decontul platformei). Decontul compară suma primită
-- cu ce trebuia primit după comisionul din contract (events.meta.contracts), pe fiecare raport.
CREATE TABLE IF NOT EXISTS payouts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL REFERENCES events(id),
  platform_id   TEXT NOT NULL REFERENCES platforms(id),
  report_id     INTEGER REFERENCES sales_reports(id),
  reference     TEXT,                          -- OP 88213 / SET-W49
  period        TEXT,                          -- „1–30 nov”
  due_on        TEXT,                          -- când trebuia să vină banii
  received_on   TEXT,                          -- NULL = încă neprimit
  amount        REAL,                          -- suma primită; NULL dacă nu a venit încă
  currency      TEXT NOT NULL DEFAULT 'RON'    -- moneda în care vine viramentul (a contractului cu platforma)
);
-- Cursurile de referință BNR: câți lei face o unitate din monedă, în ziua dată (multiplicatorul BNR e deja aplicat).
CREATE TABLE IF NOT EXISTS fx_rates (
  day           TEXT NOT NULL,
  currency      TEXT NOT NULL,
  ron           REAL NOT NULL,
  source        TEXT NOT NULL DEFAULT 'BNR',
  PRIMARY KEY (day, currency)
);

-- ───────────────────────── Puntea AI (Claude Code pe laptop) ─────────────────────────

-- Cu AI_PROVIDER=bridge, fiecare cerere AI devine un job aici. Worker-ul de pe laptop (scripts/ai-bridge.ts) îl ia,
-- îl rezolvă cu Claude Code și scrie rezultatul. Cererea din aplicație așteaptă rezultatul ca pe un apel API.
CREATE TABLE IF NOT EXISTS ai_jobs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL,                 -- cited_answer | structured
  request       TEXT NOT NULL,                 -- JSON: system, documents, prompt, json_schema
  status        TEXT NOT NULL DEFAULT 'queued',-- queued | running | done | error | expirat
  result        TEXT,                          -- JSON, forma depinde de kind
  error         TEXT,
  worker        TEXT,
  model         TEXT,
  usage         TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  claimed_at    TEXT,
  finished_at   TEXT
);
CREATE INDEX IF NOT EXISTS ai_jobs_status ON ai_jobs (status, id);

-- Ultima dată când fiecare worker a cerut de lucru (indicatorul „worker activ” din /surse).
CREATE TABLE IF NOT EXISTS ai_workers (
  worker        TEXT PRIMARY KEY,
  last_seen     TEXT NOT NULL
);

-- ───────────────────────── Conturi ─────────────────────────

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash    TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- ───────────────────────── Ciclul juridic (sincronizare, descoperire, jurnal) ─────────────────────────

-- Jurnalul schimbărilor juridice, în limbaj de om: ce s-a schimbat, unde, ce efect are. Apare în /surse.
CREATE TABLE IF NOT EXISTS legal_changes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  at            TEXT NOT NULL DEFAULT (datetime('now')),
  kind          TEXT NOT NULL,                 -- text_schimbat | modificare_neconsolidata | sursa_noua | regula_noua
                                               -- | regula_verificata | regula_scoasa | sincronizare_suspecta | eroare
  source_id     TEXT,
  rule_id       TEXT,
  summary       TEXT NOT NULL,
  detail        TEXT                           -- JSON
);
CREATE INDEX IF NOT EXISTS legal_changes_at ON legal_changes (at);

-- Acte găsite de descoperire pe Portal Legislativ și ce am decis despre ele (ca să nu le reevaluăm la nesfârșit).
CREATE TABLE IF NOT EXISTS discovered_acts (
  link          TEXT PRIMARY KEY,              -- LinkHtml de pe Portal
  tip           TEXT, numar TEXT, an INTEGER, titlu TEXT, data_vigoare TEXT,
  query         TEXT,                          -- căutarea care l-a găsit
  status        TEXT NOT NULL,                 -- relevant | irelevant | inregistrat | eroare
  reason        TEXT,
  source_id     TEXT,                          -- sursa creată, dacă a fost înregistrat
  evaluated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Blocaje pentru joburi (un singur ciclu juridic odată, chiar dacă pornesc două procese).
CREATE TABLE IF NOT EXISTS job_locks (
  name          TEXT PRIMARY KEY,
  holder        TEXT NOT NULL,
  until         TEXT NOT NULL
);

-- Valori simple ale sistemului (ultimul ciclu, ultima descoperire ...).
CREATE TABLE IF NOT EXISTS kv (
  key           TEXT PRIMARY KEY,
  value         TEXT NOT NULL,
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ───────────────────────── Instituții și depuneri ─────────────────────────

-- Contactele instituțiilor, citite de pe paginile lor oficiale și verificate (email literal, pasaj despre depunere).
CREATE TABLE IF NOT EXISTS institution_contacts (
  institution_id TEXT NOT NULL,
  scop          TEXT NOT NULL,                 -- depunere_avize | depunere_declaratii
  email         TEXT,
  page_url      TEXT,
  quote         TEXT,                          -- pasajul de pe pagina oficială care spune că acolo se depune
  status        TEXT NOT NULL,                 -- verificat | negasit | eroare
  detail        TEXT,
  checked_at    TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (institution_id, scop)
);

-- Depunerile unui eveniment: ce se trimite, cui, pe ce canal, în ce stare. Nimic nu pleacă fără aprobare.
CREATE TABLE IF NOT EXISTS filings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL REFERENCES events(id),
  obligation    TEXT NOT NULL,                 -- id din data/legal/depuneri.json
  period        TEXT,                          -- ex. 2026-12 pentru deconturi lunare
  status        TEXT NOT NULL DEFAULT 'pregatit', -- lipsa_date | pregatit | aprobat | trimis | confirmat | eroare
  channel       TEXT,                          -- email | portal | contabil | plata
  recipient     TEXT,                          -- emailul instituției (din institution_contacts, verificat)
  institution_id TEXT,
  subject       TEXT,
  body          TEXT,
  documents     TEXT NOT NULL DEFAULT '[]',    -- JSON: [{nume, cale, semnatura_ceruta}]
  missing       TEXT NOT NULL DEFAULT '[]',    -- JSON: ce lipsește ca să poată fi trimis (date, semnătură, contact)
  due_on        TEXT,
  approved_by   TEXT, approved_at TEXT,
  sent_at       TEXT, message_id TEXT, error TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (event_id, obligation, period)
);

-- Firma organizatoare a unui utilizator. Organizatorul dă doar CUI-ul; restul vine de la ANAF (registrul public).
CREATE TABLE IF NOT EXISTS organizations (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  cui           TEXT NOT NULL,
  denumire      TEXT, adresa TEXT, judet TEXT, platitor_tva INTEGER,
  reprezentant  TEXT,                          -- cine semnează (din cont sau completat o dată)
  email_contabil TEXT,                         -- unde pleacă exporturile pentru contabil (D300)
  anaf_raw      TEXT,                          -- răspunsul ANAF, păstrat ca dovadă
  verified_at   TEXT
);

-- Plățile unei depuneri. În modul demo, inițierea plății e simulată (niciun ban nu se mișcă).
CREATE TABLE IF NOT EXISTS payments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  filing_id     INTEGER NOT NULL REFERENCES filings(id),
  bank          TEXT NOT NULL,
  amount        REAL NOT NULL,
  beneficiary   TEXT,
  reference     TEXT NOT NULL,
  status        TEXT NOT NULL,                 -- initiata | autorizata | executata | respinsa
  simulated     INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ───────────────────────── Canale de vânzare, mesaje, broker ─────────────────────────

-- Mesajele trimise de HubStage în numele organizatorului către platforme (cereri de rapoarte, cereri de ofertă).
-- În modul demo nu pleacă nimic: mesajul se păstrează, marcat „simulat”.
CREATE TABLE IF NOT EXISTS messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL REFERENCES events(id),
  kind          TEXT NOT NULL,                 -- cerere_rapoarte | cerere_oferta
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL,
  recipients    TEXT NOT NULL DEFAULT '[]',    -- JSON: [{platform, nume, email}]
  without_email TEXT NOT NULL DEFAULT '[]',    -- JSON: canalele fără adresă (nume)
  simulated     INTEGER NOT NULL DEFAULT 1,
  created_by    TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Brokerul: o cerere de ofertă (un brief) trimisă deodată mai multor platforme, și ofertele primite.
CREATE TABLE IF NOT EXISTS rfqs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL REFERENCES events(id),
  brief         TEXT NOT NULL,                 -- JSON: ce a cerut organizatorul
  message_id    INTEGER REFERENCES messages(id),
  created_by    TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS offers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  rfq_id        INTEGER NOT NULL REFERENCES rfqs(id),
  platform_id   TEXT NOT NULL REFERENCES platforms(id),
  status        TEXT NOT NULL DEFAULT 'asteptare', -- asteptare | primita | acceptata | respinsa
  commission    REAL,                          -- % din încasări reținut de platformă
  buyer_fee     REAL,                          -- taxa plătită de cumpărător, lei / bilet
  payout_days   INTEGER,                       -- în câte zile după eveniment se plătesc banii
  notes         TEXT,
  simulated     INTEGER NOT NULL DEFAULT 0,
  contract_file TEXT,
  -- condițiile complete ale ofertei (broker v2); NULL = nespecificat de platformă
  payout_mode   TEXT,                          -- dupa_eveniment | saptamanal | lunar
  fee_payer     TEXT,                          -- cumparator | organizator (cine plătește taxa pe bilet)
  rebate_pct    REAL,                          -- % din încasări returnat organizatorului
  advance       REAL,                          -- avans în lei
  advance_recoup TEXT,                         -- din_vanzari | dupa_eveniment
  exclusivity_pct REAL,                        -- % din bilete doar prin platforma asta
  term_years    REAL,
  auto_renew    INTEGER,
  refund_liability TEXT,                       -- platforma | organizator | impartit
  chargeback    TEXT,                          -- platforma | organizator | impartit
  data_export   INTEGER,                       -- 1 = organizatorul primește exportul cumpărătorilor
  segregated    INTEGER,                       -- 1 = banii stau într-un cont separat / escrow
  countered_at  TEXT,                          -- când s-a cerut contraoferta
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (rfq_id, platform_id)
);

-- ───────────────────────── Bani: rate ─────────────────────────

-- Bilete cumpărate în rate. Contează cine finanțează: în ratele proprii (organizator / platformă) banii vin pe măsură
-- ce plătește cumpărătorul și riscul de neplată e al organizatorului; prin BNPL (TBI, Mokka…) sau rate pe card,
-- finanțatorul plătește tot de la început și riscul e al lui. Fără date personale: doar numărul comenzii.
CREATE TABLE IF NOT EXISTS installment_plans (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL REFERENCES events(id),
  platform_id   TEXT NOT NULL REFERENCES platforms(id),
  category      TEXT,
  financer      TEXT NOT NULL DEFAULT 'organizator', -- organizator | bnpl | card
  order_ref     TEXT,
  tickets       INTEGER NOT NULL DEFAULT 1,
  total         REAL NOT NULL,
  schedule      TEXT NOT NULL DEFAULT '[]',    -- JSON: [{due, amount, paid_on}]
  status        TEXT NOT NULL DEFAULT 'in_curs', -- in_curs | achitat | anulat
  demo          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS installment_event ON installment_plans(event_id);

-- ───────────────────────── Marketing: public, campanii, tracking ─────────────────────────

-- Publicul organizatorului, adunat din exporturile de cumpărători ale tuturor platformelor. Un contact = un email
-- (normalizat) per organizator; owner_id 0 = date demo vizibile tuturor. Newsletterele pleacă doar către cei cu
-- consimțământ. În modul demo nu pleacă nimic (simulated = 1).
CREATE TABLE IF NOT EXISTS contacts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  email         TEXT NOT NULL,
  first_name    TEXT, last_name TEXT, phone TEXT, city TEXT,
  consent       INTEGER NOT NULL DEFAULT 0,
  consent_source TEXT,                         -- de unde vine consimțământul (platforma / importul)
  demo          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, email)
);

-- Comenzile unui contact: pe ce eveniment, prin ce platformă, cât, de unde a venit (utm / cod promo).
CREATE TABLE IF NOT EXISTS contact_orders (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id    INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  event_id      TEXT NOT NULL REFERENCES events(id),
  platform_id   TEXT,
  order_ref     TEXT,
  category      TEXT,
  tickets       INTEGER NOT NULL DEFAULT 1,
  amount        REAL NOT NULL DEFAULT 0,
  currency      TEXT NOT NULL DEFAULT 'RON',
  ordered_on    TEXT,
  utm_source    TEXT, utm_medium TEXT, utm_campaign TEXT, promo_code TEXT,
  import_id     INTEGER,
  demo          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS contact_orders_event ON contact_orders(event_id);
CREATE INDEX IF NOT EXISTS contact_orders_contact ON contact_orders(contact_id);

-- Un import de cumpărători: fișierul (ca text), maparea coloanelor (automată, corectabilă) și rezultatul.
CREATE TABLE IF NOT EXISTS audience_imports (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  event_id      TEXT NOT NULL REFERENCES events(id),
  platform_id   TEXT,
  file_name     TEXT,
  raw           TEXT,                          -- conținutul, până la confirmare; golit după import
  mapping       TEXT NOT NULL DEFAULT '{}',    -- JSON: câmp → indexul coloanei
  status        TEXT NOT NULL DEFAULT 'previzualizare', -- previzualizare | importat
  result        TEXT,                          -- JSON: {randuri, noi, existente, comenzi, sarite}
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS segments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  name          TEXT NOT NULL,
  filters       TEXT NOT NULL DEFAULT '{}',
  demo          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Linkuri de tracking HubStage: /l/<cod> → pagina de bilete (orice platformă), cu UTM adăugate; numărăm clicurile.
CREATE TABLE IF NOT EXISTS tracking_links (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  event_id      TEXT REFERENCES events(id),
  code          TEXT NOT NULL UNIQUE,
  label         TEXT NOT NULL,
  target        TEXT NOT NULL,
  utm_source    TEXT, utm_medium TEXT, utm_campaign TEXT,
  spend         REAL,                          -- bugetul cheltuit pe sursa asta (introdus de organizator)
  demo          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Un clic: când și de pe ce site a venit. Fără IP, fără identificatori de persoană.
CREATE TABLE IF NOT EXISTS link_clicks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id       INTEGER NOT NULL REFERENCES tracking_links(id) ON DELETE CASCADE,
  at            TEXT NOT NULL DEFAULT (datetime('now')),
  referrer_host TEXT
);
CREATE INDEX IF NOT EXISTS link_clicks_link ON link_clicks(link_id);

-- Campanii (newslettere): către un segment, doar contactele cu consimțământ; trimiterea e simulată în demo.
CREATE TABLE IF NOT EXISTS campaigns (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id      INTEGER NOT NULL DEFAULT 0,
  event_id      TEXT REFERENCES events(id),
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL,
  filters       TEXT NOT NULL DEFAULT '{}',    -- segmentul, așa cum era la trimitere
  segment_name  TEXT,
  status        TEXT NOT NULL DEFAULT 'ciorna', -- ciorna | programata | trimisa
  scheduled_for TEXT,
  sent_at       TEXT,
  recipients    INTEGER NOT NULL DEFAULT 0,
  excluded      INTEGER NOT NULL DEFAULT 0,    -- din segment, dar fără consimțământ
  link_id       INTEGER REFERENCES tracking_links(id),
  simulated     INTEGER NOT NULL DEFAULT 1,
  demo          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ───────────────────────── Internațional: artiști străini ─────────────────────────

-- Artiștii plătiți pentru un eveniment, cu ce trebuie pentru impozitul reținut la sursă: țara de rezidență, dacă e
-- persoană fizică sau firmă (loan-out), onorariul în moneda contractului și dacă certificatul de rezidență fiscală e
-- la dosar în ziua plății. Fără date personale în plus: doar numele de scenă / al firmei.
CREATE TABLE IF NOT EXISTS artist_engagements (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id      TEXT NOT NULL REFERENCES events(id),
  name          TEXT NOT NULL,
  country       TEXT NOT NULL,                 -- ISO 3166-1 alpha-2, rezidența fiscală
  kind          TEXT NOT NULL DEFAULT 'persoana_fizica', -- persoana_fizica | firma
  fee           REAL NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'EUR',
  residence_cert INTEGER NOT NULL DEFAULT 0,
  paid_on       TEXT,                          -- ziua plății (cursul BNR al zilei); NULL = încă neplătit
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
