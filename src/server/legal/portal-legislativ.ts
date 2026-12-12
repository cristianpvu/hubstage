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
 * Aduce un act anume (tip + număr + an). Dacă API-ul întoarce mai multe acte cu același număr și an, alegem doar
 * potrivirea exactă de tip; altfel aruncăm eroare. Nu ghicim niciodată actul.
 */
export async function fetchAct(q: Required<Pick<PortalQuery, "tip" | "numar" | "an">>): Promise<PortalAct> {
  const acts = await search(q);
  const exact = acts.filter((a) => a.numar === String(q.numar));
  if (exact.length !== 1) {
    throw new Error(`Portal Legislativ: ${exact.length} rezultate pentru ${q.tip} ${q.numar}/${q.an}, aștept exact 1`);
  }
  if (!exact[0].text) throw new Error(`Portal Legislativ: ${q.tip} ${q.numar}/${q.an} a venit fără text`);
  return exact[0];
}
