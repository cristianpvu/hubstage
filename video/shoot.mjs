// Capturi din aplicație pentru video + pozițiile elementelor (pentru zoom și evidențieri), prin Chrome headless.
//   node shoot.mjs http://localhost:3123 <token-sesiune>   → public/shots/*.png și src/rects.json
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [base, token] = process.argv.slice(2);

// [nume, cale, ancoră pentru scroll (tag:text), ținte: { cheie: [selector, text cu care începe] }]
const SHOTS = [
  ["evenimente", "/evenimente", null, { sum: [".summary, section", "Încasat din"], money: [".money-strip", ""] }],
  ["azi", "/evenimente", "h3:De făcut azi", { panel: [".todo", ""] }],
  ["tablou", "/evenimente/nopti-albe/tablou", null, { kpis: [".kpis", ""], obs: [".panel", "Ce se vede în cifre"], under: ["ul.obs li", "Vinzi prea ieftin"], ritm: [".panel", "Ritm față de țintă"] }],
  ["bani", "/evenimente/nopti-albe/bani", null, { hero: [".ph > div:last-child", ""], split: [".panel", "Unde sunt cei"], eq: [".aside", ""], free: [".aside .res", ""] }],
  ["bani-prog", "/evenimente/nopti-albe/bani", "h3:Prognoza contului", { chart: [".panel", "Prognoza contului"] }],
  ["decont", "/evenimente/nopti-albe/decont", null, { kpi: ["div", "De recuperat"], mail: [".mail, aside, .panel", "Către"] }],
  ["broker", "/evenimente/om-la-luna/canale", ".rfq-h:Cererea din", { rec: [".cmp .rec", ""], table: [".cmp table", ""], row1: [".cmp tbody tr:first-child", ""] }],
  ["declaratii", "/evenimente/nopti-albe/declaratii", null, {}],
  ["lege", "/evenimente/nopti-albe/simulator?mod=lege", null, { hero: ["div", "Ai plăti mai puțin"] }],
  ["surse", "/evenimente/nopti-albe/declaratii", null, { item: ["details.it[open]", ""], prov: ["details.it[open] .prov", ""] }],
  ["artisti", "/evenimente/nopti-albe/international", "h3:Artiști străini", { table: [".panel", "Artiști străini"] }],
  ["platforme", "/platforme", null, { kpis: [".kpis", ""], table: [".panel", "Fișa fiecărei"] }],
  ["rapoarte", "/evenimente/nopti-albe/rapoarte", null, {}],
];

const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "hsv-"))}`, "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
let ws;
for (let i = 0; i < 50 && !ws; i++) { await sleep(200); try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const p = l.find((t) => t.type === "page"); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch {} }
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0; const pend = new Map();
ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d.result ?? d.error); pend.delete(d.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
await send("Network.enable");
await send("Network.setCookie", { name: "hs_session", value: token, url: base });
await send("Network.setCookie", { name: "hs_lang", value: "ro", url: base });
const rects = {};
for (const [name, path, anchor, targets] of SHOTS) {
  await send("Page.navigate", { url: base + path });
  await sleep(3500);
  const [tag, text] = anchor ? anchor.split(":") : [];
  const expr = `(() => {
    document.querySelectorAll('nextjs-portal, .as-fab').forEach(e => e.remove());
    ${name === "surse" ? `const d = [...document.querySelectorAll('details.it')].find(x => x.querySelector('.prov')) || document.querySelector('details.it'); if (d) { d.open = true; window.scrollTo(0, d.getBoundingClientRect().top + scrollY - 120); }` : ""}
    ${anchor ? `const a = [...document.querySelectorAll(${JSON.stringify(tag)})].find(e => e.textContent.startsWith(${JSON.stringify(text)})); if (a) window.scrollTo(0, a.getBoundingClientRect().top + scrollY - 24);` : ""}
    const T = ${JSON.stringify(targets)}, out = {};
    for (const [k, [sel, txt]] of Object.entries(T)) {
      const els = [...document.querySelectorAll(sel)].filter(e => !txt || e.textContent.trim().startsWith(txt) || (e.querySelector('h3,span,b') && e.querySelector('h3,span,b').textContent.trim().startsWith(txt)));
      const vis = els.map(e => e.getBoundingClientRect()).filter(r => r.width > 40 && r.height > 20 && r.bottom > 0 && r.top < innerHeight).sort((a, b) => a.width * a.height - b.width * b.height);
      if (vis[0]) out[k] = { x: Math.round(vis[0].x), y: Math.round(vis[0].y), w: Math.round(vis[0].width), h: Math.round(vis[0].height) };
    }
    return JSON.stringify(out);
  })()`;
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  await sleep(400);
  rects[name] = JSON.parse(r.result?.value ?? "{}");
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(HERE, "public/shots", `${name}.png`), Buffer.from(data, "base64"));
  console.log(name, JSON.stringify(rects[name]));
}
writeFileSync(join(HERE, "src/rects.json"), JSON.stringify(rects, null, 1));
ws.close(); proc.kill();
