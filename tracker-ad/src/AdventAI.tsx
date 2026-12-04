import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, Easing } from "remotion";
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
const XF = 14;                                            // the business video dissolves in over the end of the calendar clip
export const adventAIDuration = (day: number) => { const c = DAYS[day - 1].clip; return CLIP - XF + (c ? c.to - c.from : 150); };

export const AdventAI: React.FC<{ day: number }> = ({ day }) => {
  const f = useCurrentFrame(); const d = DAYS[day - 1]; const START = CLIP - XF;
  const title = ease(f, 6, 20) * (1 - ease(f, 62, 78));
  const fade = ease(f, START, CLIP, Easing.inOut(Easing.ease));                 // calendar -> business video, no flash
  const glow = ease(f, START, START + 8) * (1 - ease(f, START + 8, START + 40, Easing.out(Easing.quad))) * 0.32;   // a slight warm glow at first
  const lower = ease(f, CLIP + 6, CLIP + 20) * (1 - ease(f, CLIP + 84, CLIP + 98));
  return <AbsoluteFill style={{ background: "#000", fontFamily: "InterVar" }}>
    <style>{fonts}</style>
    {f < CLIP ? <OffthreadVideo src={staticFile("clips/advent-ai.mp4")} muted playbackRate={RATE} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : null}
    {d.clip ? <Sequence from={START} layout="none"><AbsoluteFill style={{ opacity: fade }}><OffthreadVideo src={staticFile(d.clip.file)} muted startFrom={d.clip.from} endAt={d.clip.to} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /></AbsoluteFill></Sequence> : null}
    <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 46%, rgba(255,236,180,1) 0%, rgba(255,214,130,.6) 55%, rgba(240,180,80,.2) 100%)", opacity: glow, mixBlendMode: "screen" }} />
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
