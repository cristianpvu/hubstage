# Video de prezentare HubStage (Remotion)

~2 minute, 1920×1080, 30 fps. Firul roșu: **un bilet de 200 de lei** — unde se duce fiecare leu (taxe, comision,
bani ținuți la platforme, bani în cont). Biletul mic din colț arată, în fiecare scenă, partea despre care e vorba.

```bash
npm install
node shoot.mjs http://localhost:3123 <token-sesiune>   # capturi din aplicație + pozițiile elementelor (src/rects.json)
node vo.mjs                                           # vocea (ElevenLabs, Nick, Eleven v4); cheia în video/.env
npx remotion studio src/index.ts                      # previzualizare
npm run render                                        # out/hubstage.mp4
```

- Scenele: `src/scenes.tsx`; ordinea, sunetul și subtitrările: `src/HubStage.tsx`; piesele comune: `src/kit.tsx`.
- Textul vocii e în `vo.mjs` (copiat în `src/lines.ts` pentru subtitrări). Ștergi `public/vo/vNN.raw.mp3` ca să refaci o replică.
- Muzica: Mixkit (licența Mixkit Free, uz comercial, fără atribuire), `public/music/mixkit-132.mp3`.
- Efectele sonore vin din proiectul video DineDroid (generate cu ElevenLabs).
- Datele din capturi sunt cele fictive din demo; nume de artiști nu apar.
