import React from "react";
import { AbsoluteFill, Freeze, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, Easing } from "remotion";
import { DAYS } from "./Advent";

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
// Where the open compartment is in the calendar clip, by source frame (measured on a 384 x 672 copy): [frame, x0, y0, x1, y1]
const KEYS: [number, number, number, number, number][] = [[112, 205, 284, 214, 392], [120, 198, 280, 228, 395], [150, 158, 271, 218, 409], [180, 138, 248, 225, 429], [205, 121, 219, 236, 458], [225, 106, 190, 250, 484], [242, 90, 161, 257, 507]];
const K = 1920 / 672, XO = (384 * K - 1080) / 2;              // the clip is shown "cover": scaled by height, cropped at the sides
const rectAt = (src: number) => { const c = Math.max(KEYS[0][0], Math.min(KEYS[KEYS.length - 1][0], src)); let a = KEYS[0], b = KEYS[KEYS.length - 1];
  for(let i = 0; i < KEYS.length - 1; i++) if(c >= KEYS[i][0] && c <= KEYS[i + 1][0]){ a = KEYS[i]; b = KEYS[i + 1]; }
  const t = b[0] === a[0] ? 0 : (c - a[0]) / (b[0] - a[0]); const L = (n: number) => a[n] + (b[n] - a[n]) * t;
  return { x: L(1) * K - XO, y: L(2) * K, w: (L(3) - L(1)) * K, h: (L(4) - L(2)) * K }; };
const OPEN = Math.round(112 / 24 * 30 / RATE);               // our frame when the door starts to open: the business video starts here
const ZOOM = 20;                                             // after the clip: push through the opening until the video fills the frame
const DONE = CLIP + ZOOM;
export const adventAIDuration = (day: number) => { const c = DAYS[day - 1].clip; return Math.max(DONE + 45, OPEN + (c ? c.to - c.from : 150)); };

export const AdventAI: React.FC<{ day: number }> = ({ day }) => {
  const f = useCurrentFrame(); const d = DAYS[day - 1];
  const title = ease(f, 6, 20) * (1 - ease(f, 62, 78));
  const src = Math.min(242, f * RATE * 24 / 30); const r = rectAt(src);
  const z = ease(f, CLIP - 1, DONE, Easing.bezier(0.5, 0, 0.2, 1));
  const S = 1 + (1080 / r.w - 1) * z; const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const glow = (1 - ease(f, OPEN, OPEN + 50, Easing.linear)) * 0.75;             // a slight glow at first, then the video is clear
  const lower = ease(f, DONE - 2, DONE + 12) * (1 - ease(f, DONE + 80, DONE + 94));
  const vid = d.clip ? <Sequence from={OPEN} layout="none"><OffthreadVideo src={staticFile(d.clip.file)} muted startFrom={d.clip.from} endAt={d.clip.to} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /></Sequence> : <div style={{ position: "absolute", inset: 0, background: "#3a2a1c" }} />;
  return <AbsoluteFill style={{ background: "#000", fontFamily: "InterVar" }}>
    <style>{fonts}</style>
    {f < DONE ? <AbsoluteFill style={{ transformOrigin: `${cx}px ${cy}px`, transform: `translate(${(540 - cx) * z}px, ${(960 - cy) * z}px) scale(${S})` }}>
      {f < CLIP - 1 ? <OffthreadVideo src={staticFile("clips/advent-ai.mp4")} muted playbackRate={RATE} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        : <Freeze frame={CLIP - 2}><OffthreadVideo src={staticFile("clips/advent-ai.mp4")} muted playbackRate={RATE} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /></Freeze>}
      {/* the business video, playing inside the open compartment */}
      {f >= OPEN ? <div style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, overflow: "hidden", boxShadow: `0 0 ${40 + 60 * glow}px ${10 + 30 * glow}px rgba(255,214,130,${0.35 + 0.5 * glow})` }}>
        {vid}
        <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 50%, #fff6d2 0%, #ffd98a 60%, #e9b24e 100%)", opacity: glow }} />
        <AbsoluteFill style={{ boxShadow: `inset 0 0 ${r.w * 0.22}px rgba(60,30,0,${0.55 * (1 - z)})` }} />
      </div> : null}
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
