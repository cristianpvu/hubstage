import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { runOnBridge, aiPausedUntilTs } from "./ai-bridge.ts";
import { locale, t as tr } from "../i18n.ts";

// Stratul AI al aplicației. Restul codului cere doar două lucruri, indiferent cine răspunde:
//   citedAnswer()  răspuns cu citate exacte din documentele date (asistentul juridic)
//   structured()   un obiect care respectă o schemă (propuneri de reguli, extragere din rapoarte)
//
// Cine răspunde se alege din AI_PROVIDER:
//   api     Claude API (ANTHROPIC_API_KEY), cu citations native și structured outputs
//   bridge  Claude Code de pe laptop, prin coada ai_jobs (scripts/ai-bridge.ts); bun pentru dezvoltare pe abonament
//   off     AI oprit; funcțiile întorc „indisponibil”, aplicația merge pe ce e deja verificat
// Implicit: api dacă există cheie, altfel off.
//
// Indiferent de provider, verificarea rămâne a noastră: citatele sunt verificate literal în ask.ts, iar obiectele
// structurate sunt validate cu schema zod înainte de folosire.

export const MODEL = "claude-opus-5";

export type Provider = "api" | "bridge" | "off";
export type Doc = { title: string; text: string };
/** Un fișier dat modelului așa cum e (PDF sau imagine), pentru extragere din rapoarte. */
export type Attachment = { name: string; media_type: "application/pdf" | "image/png" | "image/jpeg" | "image/webp"; data: string /* base64 */ };
export type CitedAnswer = {
  segments: { text: string; citations: { documentIndex: number; citedText: string }[] }[];
  model: string;
  usage?: unknown;
  refused?: boolean;
};

export function provider(): Provider {
  const p = process.env.AI_PROVIDER?.trim();
  if (p === "api" || p === "bridge" || p === "off") return p;
  return process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN ? "api" : "off";
}

/** Când abonamentul Claude Code și-a atins limita, AI-ul e considerat indisponibil până la resetare. */
export function aiPausedUntil(): number | null {
  return provider() === "bridge" ? aiPausedUntilTs() : null;
}

export function aiAvailable(): boolean {
  return provider() !== "off" && !aiPausedUntil();
}

export function providerLabel(): string {
  const paused = aiPausedUntil();
  const base = { api: "Claude API", bridge: "Claude Code (punte)", off: "AI oprit" }[provider()];
  return paused ? `${base} · ${tr("limita abonamentului atinsă, se reia după", "plan limit reached, resumes after")} ${new Date(paused).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}` : base;
}

// ───────────── API ─────────────

// Dacă un clasificator de siguranță refuză cererea, API-ul o reia pe modelul de rezervă recomandat, în același apel.
const FALLBACK: { betas: Anthropic.AnthropicBeta[]; fallbacks: "default" } = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
};

let client: Anthropic | undefined;
const api = () => (client ??= new Anthropic());

async function citedAnswerApi(system: string, documents: Doc[], question: string): Promise<CitedAnswer> {
  const res = await api().beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    thinking: { type: "adaptive" },
    output_config: { effort: "high" },
    system,
    messages: [
      {
        role: "user",
        content: [
          ...documents.map((d) => ({
            type: "document" as const,
            source: { type: "text" as const, media_type: "text/plain" as const, data: d.text },
            title: d.title,
            citations: { enabled: true },
          })),
          { type: "text", text: question },
        ],
      },
    ],
    ...FALLBACK,
  });
  if (res.stop_reason === "refusal") return { segments: [], model: res.model, refused: true };
  const segments: CitedAnswer["segments"] = [];
  for (const block of res.content) {
    if (block.type !== "text") continue;
    const citations = (block.citations ?? []).flatMap((c) =>
      c.type === "char_location" ? [{ documentIndex: c.document_index, citedText: c.cited_text }] : [],
    );
    segments.push({ text: block.text, citations });
  }
  return { segments, model: res.model, usage: res.usage };
}

function attachmentBlocks(files: Attachment[]) {
  return files.map((f) =>
    f.media_type === "application/pdf"
      ? { type: "document" as const, title: f.name, source: { type: "base64" as const, media_type: f.media_type, data: f.data } }
      : { type: "image" as const, source: { type: "base64" as const, media_type: f.media_type, data: f.data } },
  );
}

async function structuredApi<T extends z.ZodType>(system: string, documents: Doc[], prompt: string, schema: T, files: Attachment[]): Promise<z.infer<T> | null> {
  const res = await api().messages.parse({
    model: MODEL,
    max_tokens: 4000,
    thinking: { type: "adaptive" },
    system,
    messages: [
      {
        role: "user",
        content: [
          ...documents.map((d) => ({
            type: "document" as const,
            source: { type: "text" as const, media_type: "text/plain" as const, data: d.text },
            title: d.title,
          })),
          ...attachmentBlocks(files),
          { type: "text", text: prompt },
        ],
      },
    ],
    output_config: { format: zodOutputFormat(schema) },
  });
  return (res.parsed_output as z.infer<T> | null) ?? null;
}

// ───────────── Punte ─────────────

// Forma pe care o cere worker-ul de la Claude Code pentru un răspuns cu citate. Aceeași informație ca citations din API:
// textul împărțit pe segmente, fiecare cu citatele exacte și indexul documentului.
export const CitedAnswerSchema = z.object({
  segments: z.array(
    z.object({
      text: z.string(),
      citations: z.array(z.object({ document_index: z.number().int(), cited_text: z.string() })),
    }),
  ),
});

/** Schema JSON pentru --json-schema; Claude Code nu rezolvă meta-schema din câmpul $schema pus de zod. */
function jsonSchema(schema: z.ZodType): unknown {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}

// ───────────── Interfața folosită de aplicație ─────────────

export async function citedAnswer(system: string, documents: Doc[], question: string): Promise<CitedAnswer> {
  switch (provider()) {
    case "api":
      return citedAnswerApi(system, documents, question);
    case "bridge": {
      const out = await runOnBridge("cited_answer", { system, documents, prompt: question, json_schema: jsonSchema(CitedAnswerSchema) });
      const parsed = CitedAnswerSchema.safeParse(out.data);
      if (!parsed.success) throw new Error(tr(`punte: răspuns fără forma cerută (${parsed.error.issues[0]?.message})`, `bridge: answer without the required shape (${parsed.error.issues[0]?.message})`));
      return {
        segments: parsed.data.segments.map((s) => ({ text: s.text, citations: s.citations.map((c) => ({ documentIndex: c.document_index, citedText: c.cited_text })) })),
        model: out.model ?? "claude-code",
        usage: out.usage,
      };
    }
    case "off":
      throw new Error(tr("AI oprit (AI_PROVIDER=off sau fără cheie)", "AI is off (AI_PROVIDER=off or no key)"));
  }
}

export async function structured<T extends z.ZodType>(
  system: string, documents: Doc[], prompt: string, schema: T, files: Attachment[] = [],
): Promise<z.infer<T> | null> {
  switch (provider()) {
    case "api":
      return structuredApi(system, documents, prompt, schema, files);
    case "bridge": {
      const out = await runOnBridge("structured", { system, documents, prompt, json_schema: jsonSchema(schema), attachments: files });
      const parsed = schema.safeParse(out.data);
      return parsed.success ? parsed.data : null;
    }
    case "off":
      throw new Error(tr("AI oprit (AI_PROVIDER=off sau fără cheie)", "AI is off (AI_PROVIDER=off or no key)"));
  }
}

export function isApiError(e: unknown): e is InstanceType<typeof Anthropic.APIError> {
  return e instanceof Anthropic.APIError;
}
