// Worker-ul punții AI: rulează pe laptop și rezolvă cererile AI ale serverului HubStage cu Claude Code (abonament).
//
//   cp .env.bridge.example .env.bridge   # URL, parola Caddy, tokenul punții
//   npm run ai:bridge
//
// Pe server trebuie AI_PROVIDER=bridge și același AI_BRIDGE_TOKEN în .env.local.
//
// Fiecare job rulează `claude -p` izolat: director temporar gol, fără tool-uri, fără setări / MCP / CLAUDE.md,
// cu promptul de sistem al aplicației și răspuns structurat după schema JSON din job (--json-schema). Serverul
// validează oricum răspunsul (schema zod + verificarea literală a citatelor), ca la API.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";

if (existsSync(".env.bridge")) process.loadEnvFile(".env.bridge");

const URL_BASE = (process.env.HUBSTAGE_URL || "https://hubstage.dinedroid.com").replace(/\/$/, "");
const TOKEN = process.env.AI_BRIDGE_TOKEN || "";
const BASIC = process.env.HUBSTAGE_BASIC_AUTH || ""; // "user:parolă" pentru Caddy
const MODEL = process.env.AI_BRIDGE_MODEL || "opus";
const CONCURRENCY = Number(process.env.AI_BRIDGE_CONCURRENCY || 2);
const JOB_TIMEOUT_MS = Number(process.env.AI_BRIDGE_JOB_TIMEOUT_MS || 220_000);
const WORKER = `${hostname()}-${process.pid}`;

if (!TOKEN) {
  console.error("Lipsește AI_BRIDGE_TOKEN (în .env.bridge). Vezi .env.bridge.example.");
  process.exit(1);
}

type Doc = { title: string; text: string };
type Attachment = { name: string; media_type: string; data: string };
type Job = { id: number; kind: "cited_answer" | "structured"; request: { system: string; documents: Doc[]; prompt: string; json_schema: unknown; attachments?: Attachment[] } };

const headers: Record<string, string> = { "X-Bridge-Token": TOKEN, "Content-Type": "application/json" };
if (BASIC) headers.Authorization = `Basic ${Buffer.from(BASIC).toString("base64")}`;

// Ce primește Claude Code în plus față de promptul aplicației, pentru răspunsurile cu citate: echivalentul
// câmpului citations din API, cerut explicit ca JSON.
const CITATION_RULES = `

Formatul răspunsului:
- Documentele sunt numerotate de la 0, în ordinea în care apar.
- Răspunsul e o listă de segmente de text. Fiecare afirmație de fapt stă într-un segment cu cel puțin un citat.
- Un citat are document_index și cited_text. cited_text e copiat EXACT din documentul acela: aceleași cuvinte, aceeași
  ordine, fără reformulări, fără „...”, fără să lipești bucăți din locuri diferite. Un citat poate fi o propoziție sau
  o parte continuă dintr-o propoziție.
- Segmentele de legătură pot avea lista de citate goală.
- Dacă documentele nu acoperă întrebarea, întoarce un singur segment, fără citate, care spune ce nu găsești.`;

function renderDocs(docs: Doc[]): string {
  return docs.map((d, i) => `<document index="${i}" title="${d.title.replace(/"/g, "'")}">\n${d.text}\n</document>`).join("\n\n");
}

function runClaude(job: Job): Promise<{ data: unknown; model?: string; usage?: unknown }> {
  const { system, documents, prompt, json_schema, attachments = [] } = job.request;
  const sys = job.kind === "cited_answer" ? system + CITATION_RULES : system;
  const cwd = mkdtempSync(path.join(tmpdir(), "hubstage-bridge-"));
  // Atașamentele (PDF, imagini) se scriu în directorul temporar; Claude Code primește doar tool-ul Read, limitat la el.
  const names = attachments.map((a, i) => {
    const name = `${i + 1}-${a.name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(-80)}`;
    writeFileSync(path.join(cwd, name), Buffer.from(a.data, "base64"));
    return name;
  });
  const filesNote = names.length
    ? `\n\nFișierele atașate sunt în directorul curent; citește-le cu Read înainte să răspunzi: ${names.join(", ")}.`
    : "";
  const input = `${renderDocs(documents)}\n\n${prompt}${filesNote}`;
  const args = [
    "-p", "--output-format", "json", "--no-session-persistence",
    "--tools", names.length ? "Read" : "", ...(names.length ? ["--allowedTools", "Read"] : []),
    "--setting-sources", "", "--strict-mcp-config",
    "--model", MODEL, "--system-prompt", sys, "--json-schema", JSON.stringify(json_schema),
  ];
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error(`Claude Code nu a terminat în ${JOB_TIMEOUT_MS / 1000}s`)); }, JOB_TIMEOUT_MS);
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (err += b));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
      try {
        const d = JSON.parse(out);
        if (d.is_error || d.structured_output === undefined) {
          return reject(new Error(`Claude Code: ${d.subtype ?? "eroare"} ${String(d.result ?? "").slice(0, 300)}`));
        }
        resolve({ data: d.structured_output, model: Object.keys(d.modelUsage ?? {})[0], usage: { ...d.usage, total_cost_usd: d.total_cost_usd, duration_ms: d.duration_ms } });
      } catch {
        reject(new Error(`Claude Code a ieșit cu codul ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(input);
  });
}

async function post(body: unknown) {
  const res = await fetch(`${URL_BASE}/api/ai-bridge/result`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) console.error(`  rezultatul nu a fost acceptat: HTTP ${res.status}`);
}

async function loop(slot: number) {
  for (;;) {
    let job: Job | null = null;
    try {
      const res = await fetch(`${URL_BASE}/api/ai-bridge/next?worker=${encodeURIComponent(WORKER)}`, { headers, signal: AbortSignal.timeout(40_000) });
      if (res.status === 204) continue;
      if (res.status === 401) { console.error("401: verifică AI_BRIDGE_TOKEN și HUBSTAGE_BASIC_AUTH"); await sleep(10_000); continue; }
      if (!res.ok) { console.error(`HTTP ${res.status} la /next`); await sleep(5_000); continue; }
      job = (await res.json()) as Job;
    } catch (e) {
      console.error(`[${slot}] serverul nu răspunde (${(e as Error).message}); reîncerc`);
      await sleep(5_000);
      continue;
    }
    const t0 = Date.now();
    console.log(`[${slot}] job #${job.id} ${job.kind} · ${job.request.documents.length} documente${job.request.attachments?.length ? ` · ${job.request.attachments.length} fișiere` : ""}`);
    try {
      const r = await runClaude(job);
      await post({ id: job.id, ok: true, ...r });
      console.log(`[${slot}] job #${job.id} gata în ${((Date.now() - t0) / 1000).toFixed(1)}s (${r.model ?? MODEL})`);
    } catch (e) {
      const error = (e as Error).message;
      await post({ id: job.id, ok: false, error });
      console.error(`[${slot}] job #${job.id} eșuat: ${error}`);
      // Limita abonamentului: nu mai luăm joburi un timp (serverul oprește și el cererile AI până la resetare).
      if (/session limit|usage limit/i.test(error)) {
        console.error(`[${slot}] limita abonamentului Claude Code; pauză 15 minute (sau te loghezi pe alt cont și repornești worker-ul)`);
        await sleep(15 * 60 * 1000);
      }
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log(`Puntea AI: ${URL_BASE} · model ${MODEL} · ${CONCURRENCY} în paralel · worker ${WORKER}`);
await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => loop(i + 1)));
