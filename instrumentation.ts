// Pornirea serverului: învață src/i18n.ts să citească limba din cookie-ul cererii curente, sincron, ca textele să se
// poată traduce oriunde (componente, calcule, acțiuni) fără să plimbăm limba prin fiecare funcție.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { registerLangResolver, asLang, LANG_COOKIE, DEFAULT_LANG } = await import("./src/i18n");
  registerLangResolver(() => {
    const store = workUnitAsyncStorage.getStore() as { cookies?: unknown } | undefined;
    const jar = store?.cookies as { get?: (k: string) => { value?: string } | undefined } | undefined;
    if (!jar || typeof jar.get !== "function") return undefined;
    return asLang(jar.get(LANG_COOKIE)?.value) ?? DEFAULT_LANG;
  });
}
