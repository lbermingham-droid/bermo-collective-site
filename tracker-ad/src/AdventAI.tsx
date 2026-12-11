import React from "react";
import { AbsoluteFill, Img, Loop, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, Easing } from "remotion";
import { DAYS } from "./Advent";
import KEY from "./advent-key.json";

// The finished advent intro: the AI-generated calendar clip (public/clips/advent-ai.mp4,
// made in Canva, gitignored), sped up, with the series title over the opening, then the
// door's light floods the frame and resolves into that day's business video with its title.
export const AAI_FPS = 30;
const SRC_FRAMES = 243, RATE = 1.5;                       // 10.1 s at 24 fps, played 1.5x
const CLIP = Math.round((SRC_FRAMES / 24) * 30 / RATE);   // frames on our timeline
const IVORY = "#F6EBD6", GOLD = "#E3B34B";
const fonts = `@font-face{font-family:DMSerif;src:url(${staticFile("fonts/dmserif.woff2")}) format("woff2")}
@font-face{font-family:Caveat;font-weight:600;src:url(${staticFile("fonts/caveat-600.woff2")}) format("woff2")}
@font-face{font-family:InterVar;font-weight:100 900;src:url(${staticFile("fonts/inter-var.woff2")}) format("woff2")}`;
const ease = (f: number, a: number, b: number, e = Easing.bezier(0.3, 0, 0.2, 1)) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
// The calendar clip was generated with a flat magenta back wall inside the opened compartment.
// scripts: every frame is keyed (public/mattes/advent/NNNN.webp, the wall transparent) and the wall's
// box per source frame is in advent-key.json. The business video sits BEHIND the keyed frame, sized to
// the wall, so the door and the compartment's lit inner walls stay in front of it and the camera
// travels into it.
const SRC_LAST = 242, FIRST = (KEY as any).first as number, BOX = (KEY as any).box as Record<string, number[]>;
const KS = 1920 / 1344, XO2 = (768 * KS - 1080) / 2;            // source 768 x 1344 shown "cover" in 1080 x 1920
const boxAt = (n: number) => { const acc = [0, 0, 0, 0]; let c = 0; for(let k = n - 2; k <= n + 2; k++){ const b = BOX[String(Math.max(FIRST, Math.min(SRC_LAST, k)))]; if(b){ b.forEach((v, j) => { acc[j] += v; }); c++; } }
  const [x0, y0, x1, y1] = acc.map(v => v / c); return { x: x0 * KS - XO2, y: y0 * KS, w: (x1 - x0) * KS, h: (y1 - y0) * KS }; };
const pad4 = (n: number) => String(n).padStart(4, "0");
const OPEN = Math.ceil(FIRST / (RATE * 24 / 30));                // our frame when the wall first shows: the business video starts
const ZOOM = 22, DONE = CLIP + ZOOM;                             // the last push so the wall fills the frame exactly
export const adventAIDuration = (day: number) => { const c = DAYS[day - 1].clip; return DONE + 90; };   // sample length; a real business video sets this

export const AdventAI: React.FC<{ day: number }> = ({ day }) => {
  const f = useCurrentFrame(); const d = DAYS[day - 1];
  const src = Math.min(SRC_LAST, Math.floor(f * RATE * 24 / 30)); const b = boxAt(src);
  const title = ease(f, 6, 20) * (1 - ease(f, 56, 70));
  // the video is a 9:16 scene seen through the wall: centred on it and always large enough to cover it
  const vw = Math.max(b.w, b.h * 9 / 16) * 1.02, vh = vw * 16 / 9; const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const z = ease(f, CLIP - 1, DONE, Easing.bezier(0.4, 0, 0.2, 1)); const S = 1 + (1080 / vw - 1) * z;
  const glow = (1 - ease(f, OPEN, OPEN + 44, Easing.linear)) * 0.6;          // a slight golden glow at first
  const lower = ease(f, DONE, DONE + 14) * (1 - ease(f, DONE + 84, DONE + 98));
  const vid = d.clip ? <Sequence from={OPEN} layout="none"><Loop durationInFrames={d.clip.to - d.clip.from}><OffthreadVideo src={staticFile(d.clip.file)} muted startFrom={d.clip.from} endAt={d.clip.to} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /></Loop></Sequence> : <div style={{ position: "absolute", inset: 0, background: "#3a2a1c" }} />;
  return <AbsoluteFill style={{ background: "#000", fontFamily: "InterVar" }}>
    <style>{fonts}</style>
    {f < DONE ? <AbsoluteFill style={{ transformOrigin: `${cx}px ${cy}px`, transform: `translate(${(540 - cx) * z}px, ${(960 - cy) * z}px) scale(${S})` }}>
      {f >= OPEN ? <div style={{ position: "absolute", left: cx - vw / 2, top: cy - vh / 2, width: vw, height: vh, overflow: "hidden" }}>
        {vid}
        <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 50%, #fff3c9 0%, #ffd98a 65%, #e2a94a 100%)", opacity: glow }} />
        <AbsoluteFill style={{ boxShadow: `inset 0 0 ${vw * 0.16}px rgba(40,20,0,${0.5 * (1 - z)})` }} />
      </div> : null}
      <Img src={staticFile(`mattes/advent/${pad4(src)}.webp`)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 1 - ease(z, 0.55, 1, Easing.linear) }} />
    </AbsoluteFill> : vid}
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.62) 0%, transparent 34%)", opacity: title }} />
    <div style={{ position: "absolute", left: 0, right: 0, top: 150, textAlign: "center", color: IVORY, opacity: title, transform: `translateY(${(1 - title) * 20}px)`, textShadow: "0 4px 26px rgba(0,0,0,.85)" }}>
      <div style={{ fontFamily: "Caveat", fontWeight: 600, fontSize: 70, color: GOLD, transform: "rotate(-3deg)" }}>Seacoast NH</div>
      <div style={{ fontFamily: "DMSerif", fontSize: 116, lineHeight: 0.98 }}>12 Days of<br />Small Business</div>
    </div>
    <div style={{ position: "absolute", left: 60, right: 60, bottom: 250, opacity: lower, transform: `translateY(${(1 - lower) * 36}px)`, color: IVORY, textShadow: "0 3px 18px rgba(0,0,0,.75)" }}>
      <div style={{ display: "inline-block", background: "#1E4034", border: `2px solid ${GOLD}`, borderRadius: 8, padding: "8px 20px", fontWeight: 800, fontSize: 30, letterSpacing: 4 }}>DAY {day} OF 12</div>
      <div style={{ fontFamily: "DMSerif", fontSize: d.name.length > 16 ? 86 : 112, lineHeight: 1, marginTop: 14 }}>{d.name}</div>
      {d.town ? <div style={{ fontWeight: 700, fontSize: 36, letterSpacing: 3, marginTop: 10, textTransform: "uppercase" }}>{d.town}</div> : null}
    </div>
  </AbsoluteFill>;
};
