import Anthropic from "@anthropic-ai/sdk";

// Un singur loc pentru clientul Claude și modelul folosit. Fără cheie, funcțiile AI întorc „fără_cheie” și aplicația
// merge mai departe pe ce e deja verificat; nu există un mod „aproximativ” care să inventeze răspunsuri.
export const MODEL = "claude-opus-5";

// Dacă un clasificator de siguranță refuză cererea, API-ul o reia pe modelul de rezervă recomandat, în același apel.
export const FALLBACK: { betas: Anthropic.AnthropicBeta[]; fallbacks: "default" } = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
};

let client: Anthropic | undefined;

export function hasKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function ai(): Anthropic {
  client ??= new Anthropic();
  return client;
}
