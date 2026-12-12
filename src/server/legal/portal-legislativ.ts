import { decodeEntities, htmlToText } from "./text.ts";

// Clientul pentru API-ul public al Portalului Legislativ (Ministerul Justiției): SOAP, fără înregistrare.
// GetToken dă un token, Search caută după tip / număr / an / titlu / text și întoarce 10 rezultate pe pagină,
// inclusiv textul actului (câmpul Text, HTML) și linkul spre forma consolidată (LinkHtml).
//
// Forma cererilor e luată din clienții open-source care folosesc același serviciu (rboarescu/legislatie-ro-mcp,
// govro/legislatie-just-python-soap-client). Dacă Ministerul schimbă WSDL-ul, aici e singurul loc de reparat:
// https://legislatie.just.ro/apiws/FreeWebService.svc?wsdl

const SOAP_URL = "https://legislatie.just.ro/apiws/FreeWebService.svc/SOAP";
const NS_SOAP = "http://schemas.xmlsoap.org/soap/envelope/";
const NS_TEMPURI = "http://tempuri.org/";
const NS_DATA = "http://schemas.datacontract.org/2004/07/FreeWebService";
const USER_AGENT = "HubStage/0.1 (+https://github.com/cristianpvu/hubstage)";

export type PortalAct = {
  tipAct: string;
  numar: string;
  titlu: string;
  emitent: string;
  publicatie: string;
  dataVigoare: string;
  linkHtml: string;
  text: string; // textul actului, deja transformat din HTML în text simplu
};

export type PortalQuery = {
  tip?: string;      // LEGE, OUG, OG, HG, ORDIN ... (filtrat local: API-ul nu are câmp pentru tip)
  numar?: number;
  an?: number;
  titlu?: string;
  text?: string;
};

async function call(action: string, body: string): Promise<string> {
  const res = await fetch(SOAP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: `"${NS_TEMPURI}IFreeWebService/${action}"`,
      "User-Agent": USER_AGENT,
    },
    body: `<s:Envelope xmlns:s="${NS_SOAP}"><s:Body>${body}</s:Body></s:Envelope>`,
    signal: AbortSignal.timeout(30_000),
  });
  const xml = await res.text();
  if (!res.ok) throw new Error(`Portal Legislativ ${action}: HTTP ${res.status} ${xml.slice(0, 200)}`);
  return xml;
}

function field(xml: string, name: string): string {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`));
  return m ? decodeEntities(m[1]).trim() : "";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const opt = (name: string, v: unknown) => (v === undefined || v === "" ? "" : `<d4p1:${name}>${esc(String(v))}</d4p1:${name}>`);

export async function getToken(): Promise<string> {
  const xml = await call("GetToken", `<GetToken xmlns="${NS_TEMPURI}"/>`);
  const token = field(xml, "GetTokenResult");
  if (!token) throw new Error("Portal Legislativ: GetToken nu a întors un token");
  return token;
}

export async function search(q: PortalQuery, page = 0, token?: string): Promise<PortalAct[]> {
  const t = token ?? (await getToken());
  const xml = await call(
    "Search",
    `<Search xmlns="${NS_TEMPURI}"><SearchModel xmlns:d4p1="${NS_DATA}">` +
      `<d4p1:NumarPagina>${page}</d4p1:NumarPagina><d4p1:RezultatePagina>10</d4p1:RezultatePagina>` +
      opt("SearchAn", q.an) + opt("SearchNumar", q.numar) + opt("SearchText", q.text) + opt("SearchTitlu", q.titlu) +
      `</SearchModel><tokenKey>${esc(t)}</tokenKey></Search>`,
  );
  const acts = [...xml.matchAll(/<(?:\w+:)?Legi>([\s\S]*?)<\/(?:\w+:)?Legi>/g)].map(([, el]) => ({
    tipAct: field(el, "TipAct"),
    numar: field(el, "Numar"),
    titlu: field(el, "Titlu"),
    emitent: field(el, "Emitent"),
    publicatie: field(el, "Publicatie"),
    dataVigoare: field(el, "DataVigoare"),
    linkHtml: field(el, "LinkHtml"),
    text: htmlToText(field(el, "Text")),
  }));
  return q.tip ? acts.filter((a) => a.tipAct.toUpperCase().includes(q.tip!.toUpperCase())) : acts;
}

/**
 * Titlul spune anul actului: „LEGE nr. 227 din 8 septembrie 2015 privind Codul fiscal”. Filtrul SearchAn al API-ului
 * nu e anul actului (pentru 227/2015 întoarce și Legea 227/2006, republicată în 2016), deci potrivim pe titlu.
 */
export function titleMatches(titlu: string, numar: number, an: number): boolean {
  const m = titlu.replace(/\s+/g, " ").match(/nr\.\s*(\d+)\s+din\s+(.{0,40}?)\b(\d{4})\b/i);
  return Boolean(m) && Number(m![1]) === numar && Number(m![3]) === an;
}

/**
 * Găsește un act anume (tip + număr + an). Dacă rămâne mai mult sau mai puțin de un candidat, aruncăm eroare cu
 * titlurile găsite. Nu ghicim niciodată actul.
 */
export async function findAct(q: Required<Pick<PortalQuery, "tip" | "numar" | "an">>): Promise<PortalAct> {
  const acts = await search(q);
  const exact = acts.filter((a) => a.numar === String(q.numar) && titleMatches(a.titlu, q.numar, q.an));
  if (exact.length !== 1) {
    const seen = acts.map((a) => a.titlu.replace(/\s+/g, " ").slice(0, 90)).join(" | ");
    throw new Error(`Portal Legislativ: ${exact.length} acte potrivite pentru ${q.tip} ${q.numar}/${q.an}, aștept exact 1. Găsite: ${seen || "nimic"}`);
  }
  return exact[0];
}

export type Consolidated = { url: string; text: string; consolidatedOn?: string; articles: number; approvedActUrl?: string };

const PORTAL = "https://legislatie.just.ro";
const toAbsolute = (href: string) => PORTAL + href.replace(/^(~\/)?(\.\.\/)+/, "/").replace(/^\/?Public/, "/Public");

/**
 * Forma consolidată (la zi) a unui act, de pe pagina lui oficială. Asta e forma în vigoare: câmpul Text din SOAP poate
 * fi forma de bază sau trunchiat (la Codul fiscal vine cu 185 de caractere).
 */
export async function fetchConsolidated(url: string): Promise<Consolidated> {
  const abs = url.replace(/^http:/, "https:");
  const res = await fetch(abs, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`Portal Legislativ: HTTP ${res.status} la ${abs}`);
  const html = await res.text();

  // Data ultimei consolidări din „istoric consolidări” (cea mai recentă dintre cele listate; marcajul roșu lipsește
  // pe unele pagini). Atenție: Portalul nu consolidează imediat orice act; Legea 35/1994 are ultima consolidare în 2002.
  const dates = [...html.matchAll(/Consolidarea din (\d{2})\.(\d{2})\.(\d{4})/g)].map((m) => `${m[3]}-${m[2]}-${m[1]}`).sort();
  const consolidatedOn = dates.at(-1);
  const start = Math.max(0, html.search(/<span class="S_(DEN|HDR)"/));
  const body = html
    .slice(start)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<span class="TAG_COLLAPSED"[^>]*>[^<]*<\/span>/g, "")       // butoanele „+” de pliere
    .replace(/<span\b[^>]*display:\s*none[^>]*>[^<]*<\/span>/g, "")       // variantele scurte ascunse (S_*_SHORT, „...”)
    .replace(/<span\b[^>]*class="S_[A-Z]+_SHORT"[^>]*>[^<]*<\/span>/g, "")
    .replace(/<span class="S_(ART|ALN|LIT|LIN|PAR|CAP|SEC|TTL|NTA|ANX|DEN|PUB|EMT)\b/g, "\n$&");
  const text = decodeEntities(body.replace(/<[^>]+>/g, " "));
  const articles = (html.match(/class="S_ART"/g) ?? []).length;

  // Unele legi doar aprobă un cod (Legea 227/2015 → Codul fiscal); textul codului e actul legat din pagină.
  const ref = html.match(/<span class="S_REF"><A href="([^"]*DetaliiDocumentAfis\/\d+)"/i);
  return {
    url: abs,
    text,
    consolidatedOn,
    articles,
    approvedActUrl: ref ? toAbsolute(ref[1]) : undefined,
  };
}

/**
 * Actul în forma consolidată. Cu `urmeazaActulAprobat` (setat explicit în registru, ex. pentru Codul fiscal), urmează
 * linkul spre actul aprobat de lege; fără el, o pagină cu prea puține articole e tratată ca eroare, nu ca text.
 */
export async function fetchAct(
  q: Required<Pick<PortalQuery, "tip" | "numar" | "an">> & { urmeazaActulAprobat?: boolean },
): Promise<PortalAct & { consolidatedOn?: string; url: string }> {
  const act = await findAct(q);
  if (!act.linkHtml) throw new Error(`Portal Legislativ: ${q.tip} ${q.numar}/${q.an} nu are link spre forma consolidată`);
  let page = await fetchConsolidated(act.linkHtml);
  if (q.urmeazaActulAprobat) {
    if (!page.approvedActUrl) throw new Error(`Portal Legislativ: ${q.tip} ${q.numar}/${q.an} nu are link spre actul aprobat`);
    page = await fetchConsolidated(page.approvedActUrl);
  }
  if (page.articles < 1) throw new Error(`Portal Legislativ: pagina ${page.url} nu conține articole (structură schimbată?)`);
  return { ...act, text: page.text, consolidatedOn: page.consolidatedOn, url: page.url };
}
