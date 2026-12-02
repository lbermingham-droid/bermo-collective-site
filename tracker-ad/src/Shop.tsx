import React from "react";
import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";

// "Support Locals Month" reel, 1080 x 1920. Her footage (public/clips/shop.mp4,
// gitignored) re-cut into her order: intro, Little Rad Kid, Stroll Café,
// Wear House, Garrison City Beerworks, Earth Eagle, Thirsty Moose, list.
// Text style from her reference reel: one huge condensed caps name stacked
// across the frame, sitting BEHIND the subject where there is one, with a
// small handwritten line over it. Intro and end stay white and easy to read.
export const SHOP_FPS = 30;
const M = 70;                                    // side margin
const YEL = "#F5DD4B";
const fonts = `@font-face{font-family:Anton;src:url(${staticFile("fonts/anton.woff2")}) format("woff2")}
@font-face{font-family:Caveat;font-weight:600;src:url(${staticFile("fonts/caveat-600.woff2")}) format("woff2")}
@font-face{font-family:InterVar;font-weight:100 900;src:url(${staticFile("fonts/inter-var.woff2")}) format("woff2")}`;

// [source start frame, source end frame, playback rate]; cutouts exist for these source frames
const MATTES: [number, number][] = [[0, 57], [57, 84], [168, 216], [402, 474]];
const hasMatte = (n: number) => MATTES.some(([a, b]) => n >= a && n < b);
const pad4 = (n: number) => String(n).padStart(4, "0");
const ease = (f: number, a: number, b: number) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.2, 0.8, 0.2, 1) });

type Shot = { from: number; to: number; rate: number };
// Footage for one stop: plays source frames [from, to) at `rate`, with a punch-in on entry.
// `front` is drawn over the video, `behind` between the video and the subject cutout.
const Clip: React.FC<{ s: Shot; len: number; behind?: React.ReactNode; front?: React.ReactNode; dim?: number }> = ({ s, len, behind, front, dim = 0.18 }) => {
  const f = useCurrentFrame(); const src = Math.min(s.to - 1, Math.floor(s.from + f * s.rate));
  const punch = 1 + 0.09 * (1 - ease(f, 0, 9)) + 0.035 * (f / len);
  const out = ease(f, len - 5, len);
  return <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
    <AbsoluteFill style={{ transform: `scale(${punch + out * 0.06})`, filter: `blur(${out * 6}px)` }}>
      <OffthreadVideo src={staticFile("clips/shop.mp4")} muted startFrom={s.from} playbackRate={s.rate} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(0,0,0,${dim + 0.22}) 0%, rgba(0,0,0,${dim}) 45%, rgba(0,0,0,${dim + 0.25}) 100%)` }} />
      {behind}
      {behind && hasMatte(src) ? <Img src={staticFile(`mattes/shop/${pad4(src)}.webp`)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /> : null}
    </AbsoluteFill>
    {front}
  </AbsoluteFill>;
};

// One line of huge condensed caps stretched edge to edge, landing with a spring.
const Big: React.FC<{ t: string; y: number; h: number; at: number; color?: string; shadow?: boolean }> = ({ t, y, h, at, color = YEL, shadow }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig(); const s = spring({ frame: f - at, fps, config: { damping: 15, stiffness: 210, mass: 0.7 } });
  return <svg width={1080} height={h * 1.08} style={{ position: "absolute", left: 0, top: y, overflow: "visible", opacity: Math.min(1, s * 1.6), transform: `translateY(${(1 - s) * 70}px) scaleY(${0.86 + 0.14 * s})`, transformOrigin: "50% 100%" }}>
    <text x={M} y={h} textLength={1080 - M * 2} lengthAdjust="spacingAndGlyphs" style={{ fontFamily: "Anton", fontSize: h * 1.16, fill: color, filter: shadow ? "drop-shadow(0 6px 18px rgba(0,0,0,.45))" : undefined }}>{t}</text>
  </svg>;
};
// The handwritten line, written on left to right.
const Script: React.FC<{ t: string; x?: number; y: number; at: number; size?: number; rot?: number }> = ({ t, x = M + 10, y, at, size = 112, rot = -4 }) => {
  const f = useCurrentFrame(); const k = ease(f, at, at + 12);
  return <div style={{ position: "absolute", left: x, top: y, fontFamily: "Caveat", fontWeight: 600, fontSize: size, lineHeight: 1, color: "#fff", transform: `rotate(${rot}deg)`, clipPath: `inset(-20% ${100 - k * 100}% -30% -5%)`, textShadow: "0 3px 14px rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>{t}</div>;
};
// Small clean line (town, trivia night), always in front and readable.
const Tag: React.FC<{ t: string; y: number; at: number; size?: number; color?: string }> = ({ t, y, at, size = 40, color = "#fff" }) => {
  const f = useCurrentFrame(); const k = ease(f, at, at + 10);
  return <div style={{ position: "absolute", left: M, right: M, top: y, textAlign: "center", fontFamily: "InterVar", fontWeight: 800, fontSize: size, letterSpacing: size * 0.14, textTransform: "uppercase", color, opacity: k, transform: `translateY(${(1 - k) * 20}px)`, textShadow: "0 2px 16px rgba(0,0,0,.6)" }}>{t}</div>;
};

// ---- the stops ---------------------------------------------------------------
type Stop = { inFront?: boolean; shot: Shot; len: number; script: string; lines: string[]; where: string; extra?: string; top?: number; size?: number };
const STOPS: Stop[] = [
  { shot: { from: 57, to: 216, rate: 1 }, len: 159, script: "first stop", lines: ["LITTLE", "RAD KID"], where: "Kids' clothing", top: 250, size: 300, inFront: true },
  { shot: { from: 309, to: 402, rate: 0.8 }, len: 116, script: "coffee at", lines: ["STROLL", "CAFÉ"], where: "Portsmouth, NH", top: 250, size: 320 },
  { shot: { from: 216, to: 309, rate: 0.8 }, len: 116, script: "then shop", lines: ["WEAR", "HOUSE"], where: "Portsmouth, NH", top: 250, size: 320 },
  { shot: { from: 474, to: 510, rate: 0.55 }, len: 66, script: "beers at", lines: ["GARRISON", "CITY", "BEERWORKS"], where: "Dover, NH", top: 230, size: 220 },
  { shot: { from: 402, to: 438, rate: 0.55 }, len: 66, script: "trivia night", lines: ["EARTH", "EAGLE"], where: "Somersworth, NH", extra: "Trivia Wednesdays", top: 250, size: 330, inFront: true },
  { shot: { from: 438, to: 474, rate: 0.55 }, len: 66, script: "or on Tuesdays", lines: ["THIRSTY", "MOOSE"], where: "Dover, NH", extra: "Trivia Tuesdays", top: 250, size: 330, inFront: true },
];
const StopScene: React.FC<{ s: Stop }> = ({ s }) => {
  const size = s.size || 300, top = s.top || 250, gap = size * 0.06;
  const lines = s.lines.map((t, i) => <Big key={i} t={t} y={top + i * (size + gap)} h={size} at={2 + i * 4} />);
  const bottom = top + s.lines.length * (size + gap);
  return <Clip s={s.shot} len={s.len} behind={s.inFront ? undefined : <>{lines}</>} front={<>
    {s.inFront ? lines : null}
    <Script t={s.script} y={top - 92} at={0} />
    <Tag t={s.where} y={Math.max(bottom + 30, 1420)} at={10} />
    {s.extra ? <Tag t={s.extra} y={Math.max(bottom + 30, 1420) + 66} at={16} color={YEL} size={46} /> : null}
  </>} />;
};

// ---- intro + end -------------------------------------------------------------
const INTRO = 84, END = 120;
const Intro: React.FC = () => <Clip s={{ from: 0, to: 57, rate: 0.68 }} len={INTRO} dim={0.25}
  behind={<><Big t="SUPPORT" y={330} h={168} at={6} color="#fff" /><Big t="LOCALS" y={510} h={168} at={10} color="#fff" /><Big t="MONTH" y={690} h={168} at={14} color={YEL} /></>}
  front={<><Tag t="Shop small" y={180} at={0} size={34} /><Script t="it's" x={M + 4} y={232} at={2} size={110} />
    <Tag t="6 spots on the Seacoast to love this month" y={1340} at={24} size={30} /></>} />;
const LIST: [string, string][] = [["Little Rad Kid", ""], ["Stroll Café", "Portsmouth"], ["Wear House", "Portsmouth"], ["Garrison City Beerworks", "Dover"], ["Earth Eagle", "Somersworth"], ["Thirsty Moose", "Dover"]];
const End: React.FC = () => { const f = useCurrentFrame();
  return <Clip s={{ from: 510, to: 570, rate: 0.5 }} len={END + 6} dim={0.42} front={<>
    <Tag t="Shop small" y={250} at={0} size={34} />
    <Big t="SUPPORT LOCALS" y={300} h={150} at={2} color="#fff" shadow />
    <div style={{ position: "absolute", left: M, right: M, top: 560, fontFamily: "InterVar", color: "#fff", textShadow: "0 2px 14px rgba(0,0,0,.6)" }}>
      {LIST.map(([n, town], i) => { const k = ease(f, 10 + i * 4, 20 + i * 4); return <div key={n} style={{ display: "flex", alignItems: "baseline", gap: 22, padding: "16px 0", borderBottom: i < LIST.length - 1 ? "2px solid rgba(255,255,255,.22)" : "none", opacity: k, transform: `translateX(${(1 - k) * -40}px)` }}>
        <span style={{ fontFamily: "Anton", fontSize: 50, color: YEL, width: 48 }}>{i + 1}</span>
        <span style={{ fontSize: 46, fontWeight: 800, letterSpacing: -0.8, flex: 1 }}>{n}</span>
        <span style={{ fontSize: 34, fontWeight: 600, opacity: 0.85 }}>{town}</span>
      </div>; })}
    </div>
    <Tag t="Trivia: Moose Tue · Earth Eagle Wed" y={1300} at={40} size={30} color={YEL} />
    <Script t="share it & shop small this week" x={M} y={1440} at={48} size={78} rot={-3} />
  </>} />; };

export const SHOP_DURATION = INTRO + STOPS.reduce((a, s) => a + s.len, 0) + END;
export const ShopSmall: React.FC = () => { let at = INTRO;
  return <AbsoluteFill style={{ background: "#000" }}>
    <style>{fonts}</style>
    <Sequence durationInFrames={INTRO} layout="none"><Intro /></Sequence>
    {STOPS.map((s, i) => { const from = at; at += s.len; return <Sequence key={i} from={from} durationInFrames={s.len} layout="none"><StopScene s={s} /></Sequence>; })}
    <Sequence from={at} durationInFrames={END} layout="none"><End /></Sequence>
  </AbsoluteFill>; };
