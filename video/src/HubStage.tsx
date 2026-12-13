import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile } from "remotion";
import { AiLabel, Captions, clamp } from "./kit";
import { Bani, Broker, Central, Decont, Finale, Hook, Impact, Lege, Platforms, Reveal, Surse, Tablou, Taxes } from "./scenes";
import VO from "./vo.json";
import { LINES } from "./lines";

export const FPS = 30;
const LEAD = 12, TAIL = 16; // cadre înainte și după fiecare replică
type Scene = { id: keyof typeof LINES; C: React.FC<{ dur: number }>; extra?: number; sfx?: string };
const SCENES: Scene[] = [
  { id: "v01", C: Hook, sfx: "woosh.mp3" },
  { id: "v02", C: Taxes, sfx: "dun.wav" },
  { id: "v03", C: Platforms, sfx: "woosh.mp3" },
  { id: "v04", C: Reveal, sfx: "ding.wav", extra: 10 },
  { id: "v05", C: Tablou, sfx: "woosh.mp3" },
  { id: "v06", C: Bani, sfx: "woosh.mp3" },
  { id: "v07", C: Decont, sfx: "kaching.wav" },
  { id: "v08", C: Broker, sfx: "woosh.mp3" },
  { id: "v09", C: Lege, sfx: "woosh.mp3" },
  { id: "v09b", C: Surse, sfx: "woosh.mp3" },
  { id: "v10", C: Central, sfx: "woosh.mp3" },
  { id: "v10b", C: Impact, sfx: "ding.wav", extra: 20 },
  { id: "v11", C: Finale, sfx: "success.mp3", extra: 150 },
];
const durOf = (s: Scene) => LEAD + Math.ceil((VO as Record<string, number>)[s.id] * FPS) + TAIL + (s.extra ?? 0);
export const TOTAL = SCENES.reduce((a, s) => a + durOf(s), 0);

export const HubStage: React.FC = () => {
  let from = 0;
  return (
    <AbsoluteFill style={{ background: "#120E16" }}>
      {SCENES.map((s) => {
        const dur = durOf(s), start = from;
        from += dur;
        const vo = Math.ceil((VO as Record<string, number>)[s.id] * FPS);
        return (
          <Sequence key={s.id} from={start} durationInFrames={dur}>
            <s.C dur={dur} />
            <Sequence from={LEAD}><Audio src={staticFile(`vo/${s.id}.wav`)} /></Sequence>
            {s.sfx ? <Audio src={staticFile(`sfx/${s.sfx}`)} volume={0.35} /> : null}
            <Captions text={LINES[s.id]} start={LEAD} dur={vo} />
          </Sequence>
        );
      })}
      <AiLabel />
      <Audio src={staticFile("music/mixkit-132.mp3")} volume={(f) => 0.09 * interpolate(f, [0, 20, TOTAL - 90, TOTAL - 5], [0, 1, 1, 0], clamp)} />
    </AbsoluteFill>
  );
};
