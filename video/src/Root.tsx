import React from "react";
import { Composition } from "remotion";
import { HubStage, TOTAL, FPS } from "./HubStage";

export const Root: React.FC = () => <Composition id="HubStage" component={HubStage} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />;
