// La pornirea serverului: rapoartele programate pentru parteneri (verificate din oră în oră). HUBSTAGE_DIGESTS=off le oprește.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.HUBSTAGE_DIGESTS === "off") return;
  const { startDigests } = await import("./src/server/digest.ts");
  startDigests();
}
