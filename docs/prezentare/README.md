# Prezentarea HubStage (HACKSTAGE 2026)

`HubStage.pdf` e generat din `prezentare.html` (stilul aplicației, capturi reale din `img/`).

```bash
node docs/prezentare/cdp.mjs shots http://localhost:3123 <token-sesiune>   # refă capturile din aplicație
node docs/prezentare/cdp.mjs pdf                                          # refă PDF-ul
```

Folosește Chrome-ul instalat (headless, prin DevTools Protocol), fără dependențe noi.
