// Capturi din aplicație și PDF-ul prezentării, prin Chrome headless (Chrome DevTools Protocol, fără dependențe).
// node docs/prezentare/cdp.mjs shots <baseUrl> <sessionToken>   → docs/prezentare/img/*.png
// node docs/prezentare/cdp.mjs pdf                               → docs/prezentare/HubStage.pdf
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "hs-"))}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  let ws;
  for (let i = 0; i < 50 && !ws; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch {}
  }
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); }
    else listeners.forEach((f) => f(d));
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const waitLoad = () => new Promise((r) => { const f = (d) => { if (d.method === "Page.loadEventFired") { listeners.splice(listeners.indexOf(f), 1); r(); } }; listeners.push(f); });
  await send("Page.enable");
  return { send, waitLoad, close: () => { ws.close(); proc.kill(); } };
}

async function shots(base, token, only) {
  const c = await launch();
  await c.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  await c.send("Network.enable");
  await c.send("Network.setCookie", { name: "hs_session", value: token, url: base });
  await c.send("Network.setCookie", { name: "hs_lang", value: "ro", url: base });
  // [nume fișier, cale, scroll până la selector (opțional), înălțime]
  const list = [
    ["evenimente", "/evenimente"],
    ["tablou", "/evenimente/nopti-albe/tablou"],
    ["bani", "/evenimente/nopti-albe/bani"],
    ["bani-prognoza", "/evenimente/nopti-albe/bani", "h3:Prognoza contului"],
    ["buget", "/evenimente/nopti-albe/buget"],
    ["broker", "/evenimente/om-la-luna/canale", ".rfq-h:Cererea din"],
    ["declaratii", "/evenimente/nopti-albe/declaratii"],
    ["lege", "/evenimente/nopti-albe/simulator?mod=lege"],
    ["decont", "/evenimente/nopti-albe/decont"],
    ["lansare", "/evenimente/nopti-albe/anunta"],
    ["marketing", "/evenimente/nopti-albe/marketing"],
    ["rapoarte", "/evenimente/nopti-albe/rapoarte"],
    ["artisti-straini", "/evenimente/nopti-albe/international", "h3:Artiști străini"],
    ["avize", "/evenimente/nopti-albe/avize"],
    ["artisti", "/evenimente/nopti-albe/artisti"],
    ["platforme", "/platforme"],
    ["partajare", "/evenimente/nopti-albe/tablou", "h3:Trimite raportul"],
    ["surse", "/evenimente/nopti-albe/declaratii"],
    ["azi", "/evenimente", "h3:De făcut azi"],
  ];
  for (const [name, path, anchor] of list.filter(([n]) => !only || only.split(",").includes(n))) {
    const loaded = c.waitLoad();
    await c.send("Page.navigate", { url: base + path });
    await loaded;
    await sleep(1800);
    const [tag, text] = anchor ? anchor.split(":") : [];
    await c.send("Runtime.evaluate", {
      expression: `(() => {
        document.querySelectorAll('nextjs-portal').forEach(e => e.remove());
        ${name === "surse" ? `const d = [...document.querySelectorAll('details.it')].find(x => x.querySelector('.prov')); if (d) { d.open = true; window.scrollTo(0, d.getBoundingClientRect().top + scrollY - 140); }` : ""}
        ${anchor ? `const el = [...document.querySelectorAll(${JSON.stringify(tag)})].find(e => e.textContent.startsWith(${JSON.stringify(text)}));
        if (el) window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 24);` : ""}
      })()`,
    });
    await sleep(500);
    const { data } = await c.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(HERE, "img", `${name}.png`), Buffer.from(data, "base64"));
    console.log("ok", name);
  }
  c.close();
}

async function pdf() {
  const c = await launch();
  const loaded = c.waitLoad();
  await c.send("Page.navigate", { url: "file://" + join(HERE, "prezentare.html") });
  await loaded;
  await sleep(2500); // fonturile
  const { data } = await c.send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
  writeFileSync(join(HERE, "HubStage.pdf"), Buffer.from(data, "base64"));
  console.log("ok pdf");
  c.close();
}

async function preview(out) {
  const c = await launch();
  await c.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const loaded = c.waitLoad();
  await c.send("Page.navigate", { url: "file://" + join(HERE, "prezentare.html") });
  await loaded;
  await sleep(2500);
  const n = (await c.send("Runtime.evaluate", { expression: "document.querySelectorAll('section.s').length", returnByValue: true })).result.value;
  for (let i = 0; i < n; i++) {
    const { data } = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 80, clip: { x: 0, y: i * 900, width: 1600, height: 900, scale: 0.5 }, captureBeyondViewport: true });
    writeFileSync(join(out, `slide-${String(i + 1).padStart(2, "0")}.jpg`), Buffer.from(data, "base64"));
  }
  console.log("ok", n);
  c.close();
}

const [cmd, a, b, only] = process.argv.slice(2);
if (cmd === "shots") await shots(a, b, only);
else if (cmd === "pdf") await pdf();
else if (cmd === "preview") await preview(a);
else console.log("folosire: shots <baseUrl> <token> | pdf");
