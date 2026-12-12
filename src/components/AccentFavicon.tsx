"use client";

import { useEffect } from "react";

/** Favicon-ul HS, cu treapta în culoarea evenimentului (--accent). Se redesenează când se schimbă culoarea. */
export function AccentFavicon() {
  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"][data-accent]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      link.dataset.accent = "1";
      document.head.appendChild(link);
    }
    const cv = document.createElement("canvas");
    cv.width = cv.height = 64;
    const c = cv.getContext("2d");
    let last = "";
    const draw = () => {
      if (!c || !link) return;
      const a = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#7B5CFF";
      if (a === last) return;
      last = a;
      c.clearRect(0, 0, 64, 64);
      c.fillStyle = "#120E16";
      c.beginPath();
      c.roundRect(0, 0, 64, 64, 14);
      c.fill();
      c.fillStyle = "#F3EEF5";
      c.font = '900 44px "Big Shoulders Display", Impact, sans-serif';
      c.fillText("H", 8, 51);
      const hw = c.measureText("H").width;
      c.fillText("S", 8 + hw + 1, 43);
      const sw = c.measureText("S").width;
      c.fillStyle = a;
      c.fillRect(8 + hw - 1, 45, sw + 4, 7);
      link.href = cv.toDataURL("image/png");
    };
    document.fonts?.ready.then(() => { last = ""; draw(); });
    draw();
    const t = setInterval(draw, 250); // la login culoarea se schimbă continuu
    return () => clearInterval(t);
  }, []);
  return null;
}
