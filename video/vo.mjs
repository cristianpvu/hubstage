// Vocea video-ului (ElevenLabs, vocea Nick, Eleven v4, în română), câte un fișier pe replică.
// Generează doar ce lipsește (șterge un mp3 ca să-l refaci), taie liniștea de la capete, aduce totul la același nivel
// și scrie durata fiecărei replici în src/vo.json.  node vo.mjs
// Cheia: ELEVENLABS_API_KEY în video/.env (nu intră în git).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(readFileSync(join(HERE, ".env"), "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
const VOICE = "jZnpFkNYb90WJdOz4bBb"; // Nick
const MODEL = "eleven_v4";

// Numerele în litere, ca să le citească bine.
export const LINES = {
  v01: "Un bilet de două sute de lei. Câți bani ajung, de fapt, la organizator? Și când?",
  v02: "Optzeci de lei pleacă la stat: TVA, drepturi de autor, timbre, impozitul pe spectacole. Cinci instituții, cinci termene diferite.",
  v03: "Restul stă la platforme. Fiecare cu raportul ei, cu comisionul ei, și cu banii ținuți până după eveniment. Iar organizatorul pune totul cap la cap, într-un Excel.",
  v04: "HubStage e back-office-ul organizatorului, peste toate platformele de ticketing.",
  v05: "Orice raport, în lei sau în euro, PDF, Excel sau captură de ecran, devine o singură cifră. Prognoza vine din vânzările evenimentelor tale, iar HubStage îți spune și când vinzi prea ieftin.",
  v06: "Și răspunde la întrebarea pe care și-o pune orice organizator: câți bani am acum? Ai două sute treizeci și șapte de mii în cont, dar după taxe, costuri și artist, ești pe minus până vin viramentele. Afli cu săptămâni înainte.",
  v07: "Fiecare plată e comparată cu contractul. Entertix a reținut o mie o sută optzeci și șase de lei în plus. Emailul de recuperare e deja scris.",
  v08: "Iar la contractul următor, cel mai mic comision nu e cea mai ieftină ofertă. Trei virgulă nouă la sută, dar banii vin după patruzeci și cinci de zile, cu opt clauze riscante.",
  v09: "Declarațiile se calculează singure, cu articolul de lege lângă fiecare cifră. Iar dacă se schimbă legea, vezi pe loc cât plătești: unsprezece mii șase sute de lei mai puțin, doar la Nopți Albe.",
  v09b: "Și cifrele rămân corecte: textele oficiale ale legilor sunt verificate automat, iar fiecare sumă are lângă ea citatul exact din lege.",
  v10: "Și pentru că stă deasupra tuturor platformelor, HubStage îți arată ce nicio platformă nu poate: cine îți ține banii, cine reține prea mult, și ce ai de făcut azi.",
  v10b: "Organizatorul se ocupă de artist, de scenă și de public. HubStage se ocupă de bani, de taxe și de hârtii. Un organizator mic are, în sfârșit, același back-office ca un festival mare.",
  v11: "Același bilet de două sute de lei. Acum știi unde e fiecare leu. HubStage.",
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const SRC = join(HERE, "public/vo");
  mkdirSync(SRC, { recursive: true });
  let chars = 0;
  for (const [id, text] of Object.entries(LINES)) {
    const raw = join(SRC, `${id}.raw.mp3`);
    if (existsSync(raw)) continue;
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": env.ELEVENLABS_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ text, model_id: MODEL, language_code: "ro" }),
    });
    if (!r.ok) { console.log(id, r.status, await r.text()); continue; }
    writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
    chars += Number(r.headers.get("character-cost") || 0);
    console.log("ok", id);
  }
  console.log("credite folosite:", chars);
  // liniștea de la capete tăiată, nivel egal (loudnorm), durata exactă
  const durations = {};
  for (const id of Object.keys(LINES)) {
    const raw = join(SRC, `${id}.raw.mp3`), out = join(SRC, `${id}.wav`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-af",
      "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse,loudnorm=I=-16:TP=-1.5:LRA=11",
      "-ar", "44100", "-ac", "1", out]);
    const d = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).toString().trim());
    durations[id] = Math.round(d * 1000) / 1000;
  }
  writeFileSync(join(HERE, "src/vo.json"), JSON.stringify(durations, null, 1));
  console.log(durations, "total", Object.values(durations).reduce((a, b) => a + b, 0).toFixed(1), "s");
}
