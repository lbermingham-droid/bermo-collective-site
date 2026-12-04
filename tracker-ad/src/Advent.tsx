import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, interpolate, spring, staticFile, useCurrentFrame, Easing } from "remotion";

// "12 Days of Small Business" — the advent-calendar INTRO for each day's reel (1080 x 1920).
// A Seacoast NH Christmas night: harbor, lighthouse, snow. Twelve doors. The day's door
// shakes, the camera pushes in, the door swings open and that business's video is already
// playing inside; the push finishes with the video full screen, then it just plays.
// One composition per day: change DAYS[n] (name, town, clip) and render `Advent` with --props='{"day":n}'.
export const ADVENT_FPS = 30;
const NAVY = "#0E2238", DEEP = "#081626", CRAN = "#B3262B", PINE = "#1F5A45", CREAM = "#F6EBD6", GOLD = "#E3B34B", SEA = "#16405A";
const fonts = `@font-face{font-family:DMSerif;src:url(${staticFile("fonts/dmserif.woff2")}) format("woff2")}
@font-face{font-family:Caveat;font-weight:600;src:url(${staticFile("fonts/caveat-600.woff2")}) format("woff2")}
@font-face{font-family:InterVar;font-weight:100 900;src:url(${staticFile("fonts/inter-var.woff2")}) format("woff2")}`;
const ease = (f: number, a: number, b: number, e = Easing.bezier(0.3, 0, 0.2, 1)) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const rnd = (i: number, k = 1) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

// ---- the 12 days. clip = file in public/clips + source frame range; null = not filmed yet ----
type Day = { name: string; town: string; clip?: { file: string; from: number; to: number } };
export const DAYS: Day[] = [
  { name: "Little Rad Kid", town: "Kids' clothing", clip: { file: "clips/shop.mp4", from: 57, to: 216 } },
  { name: "Stroll Café", town: "Portsmouth, NH", clip: { file: "clips/shop.mp4", from: 309, to: 402 } },
  { name: "Wear House", town: "Portsmouth, NH", clip: { file: "clips/shop.mp4", from: 216, to: 309 } },
  { name: "Garrison City Beerworks", town: "Dover, NH", clip: { file: "clips/shop.mp4", from: 474, to: 510 } },
  { name: "Earth Eagle", town: "Somersworth, NH", clip: { file: "clips/shop.mp4", from: 402, to: 438 } },
  { name: "Thirsty Moose", town: "Dover, NH", clip: { file: "clips/shop.mp4", from: 438, to: 474 } },
  { name: "Day 7", town: "" }, { name: "Day 8", town: "" }, { name: "Day 9", town: "" }, { name: "Day 10", town: "" }, { name: "Day 11", town: "" }, { name: "Day 12", town: "" },
];

// ---- layout: 4 x 3 doors, each 9:16 so the video inside matches the frame exactly ----
const DW = 196, DH = 348, GAP = 24, GX = (1080 - (4 * DW + 3 * GAP)) / 2, GY = 424;
const rect = (i: number) => ({ x: GX + (i % 4) * (DW + GAP), y: GY + Math.floor(i / 4) * (DH + GAP) });
const DOOR_COL = [CRAN, PINE, CREAM, NAVY, PINE, CREAM, CRAN, NAVY, CREAM, CRAN, NAVY, PINE];
const ICONS: React.ReactNode[] = [
  <path d="M12 2l2.6 6.2 6.7.5-5.1 4.4 1.6 6.6L12 16.200 6.200 19.700l1.600-6.600L2.700 8.700l6.700-.5z" />,                                   // star
  <path d="M12 2l5 7h-3l4 6h-3l4 6H5l4-6H6l4-6H7zM11 21h2v2h-2z" />,                                                                   // tree
  <><circle cx="12" cy="5" r="2.200" fill="none" strokeWidth="1.800" stroke="currentColor" /><path d="M12 7v14M5 13c0 5 3.500 8 7 8s7-3 7-8M8 11h8" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" /></>,   // anchor
  <path d="M12 2v20M3.300 7l17.400 10M20.700 7L3.300 17M12 5l-2-2M12 5l2-2M12 19l-2 2M12 19l2 2" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" />,   // snowflake
];
const Door: React.FC<{ i: number; open: number; shake: number; done: boolean }> = ({ i, open, shake, done }) => {
  const c = DOOR_COL[i], ink = c === CREAM ? CRAN : CREAM;
  return <div style={{ position: "absolute", inset: 0, transformOrigin: "0% 50%", transform: `rotateY(${-open * 112}deg) rotateZ(${shake}deg)`, backfaceVisibility: "hidden", borderRadius: 14, background: c,
    boxShadow: `inset 0 0 0 5px ${ink === CREAM ? "rgba(246,235,214,.9)" : CRAN}, inset 0 0 0 9px ${c}, inset 0 0 0 11px ${GOLD}, 0 10px 22px rgba(0,0,0,.4)`, opacity: done ? 0.55 : 1 }}>
    <div style={{ position: "absolute", left: 0, right: 0, top: 46, textAlign: "center", fontFamily: "DMSerif", fontSize: 138, lineHeight: 1, color: ink }}>{i + 1}</div>
    <svg viewBox="0 0 24 24" width={58} height={58} style={{ position: "absolute", left: (DW - 58) / 2, bottom: 62, color: GOLD, fill: GOLD }}>{ICONS[i % ICONS.length]}</svg>
    <div style={{ position: "absolute", right: 14, top: DH / 2 - 9, width: 18, height: 18, borderRadius: 9, background: GOLD, boxShadow: "0 2px 4px rgba(0,0,0,.4)" }} />
    {done ? <div style={{ position: "absolute", left: 0, right: 0, bottom: 20, textAlign: "center", fontFamily: "InterVar", fontWeight: 800, fontSize: 17, letterSpacing: 3, color: ink }}>OPENED</div> : null}
  </div>;
};

// ---- the Seacoast night ----
const Snow: React.FC<{ n?: number; o?: number }> = ({ n = 90, o = 1 }) => { const f = useCurrentFrame();
  return <AbsoluteFill style={{ opacity: o }}>{Array.from({ length: n }, (_, i) => { const sp = 2.200 + rnd(i) * 4.500, r = 3 + rnd(i, 2) * 7; const y = ((rnd(i, 3) * 2100 + f * sp) % 2100) - 90, x = rnd(i, 4) * 1080 + Math.sin(f / 26 + i) * 22;
    return <div key={i} style={{ position: "absolute", left: x, top: y, width: r, height: r, borderRadius: r, background: "#fff", opacity: 0.35 + rnd(i, 5) * 0.6, filter: r > 8 ? "blur(1.500px)" : undefined }} />; })}</AbsoluteFill>; };
const Harbor: React.FC = () => { const f = useCurrentFrame(); const beam = Math.sin(f / 22) * 26;
  return <svg width={1080} height={520} viewBox="0 0 1080 520" style={{ position: "absolute", left: 0, bottom: 0 }}>
    <rect x={0} y={330} width={1080} height={190} fill={SEA} />
    {Array.from({ length: 16 }, (_, i) => <rect key={i} x={rnd(i, 7) * 1000} y={350 + rnd(i, 8) * 150} width={50 + rnd(i, 9) * 90} height={4} rx={2} fill="#fff" opacity={0.08 + 0.08 * Math.sin(f / 14 + i)} />)}
    {/* far shore: steeple, brick blocks, lift bridge */}
    <g fill={DEEP}>
      <rect x={0} y={270} width={1080} height={70} /><rect x={40} y={220} width={120} height={60} /><rect x={190} y={236} width={90} height={44} /><path d="M300 280V190h34v90zM306 190l11-56 11 56z" /><rect x={360} y={228} width={130} height={52} />
      <rect x={560} y={150} width={16} height={130} /><rect x={700} y={150} width={16} height={130} /><rect x={540} y={206} width={196} height={12} /><rect x={556} y={150} width={164} height={8} />
    </g>
    {Array.from({ length: 26 }, (_, i) => <rect key={i} x={48 + (i * 37) % 440} y={232 + (i % 3) * 14} width={7} height={8} fill={GOLD} opacity={0.5 + 0.5 * rnd(i, 11)} />)}
    {/* lighthouse on its ledge */}
    <path d="M800 330l40-34h200l40 34z" fill={DEEP} />
    <path d={`M905 96 L${905 - 520} ${96 + beam * 4 - 60} L${905 - 520} ${96 + beam * 4 + 60}Z`} fill={GOLD} opacity={0.16} />
    <path d="M880 296l12-170h26l12 170z" fill={CREAM} /><path d="M884 236h42l-2-34h-38z" fill={CRAN} />
    <rect x={886} y={98} width={38} height={28} rx={3} fill={DEEP} /><rect x={893} y={103} width={24} height={18} fill={GOLD} /><path d="M882 98h46l-23-24z" fill={CRAN} /><rect x={878} y={124} width={54} height={6} fill={DEEP} />
    {/* tugboat with a wreath */}
    <g transform={`translate(${150 + Math.sin(f / 40) * 10} ${372 + Math.sin(f / 16) * 3})`}>
      <path d="M0 40h190l-22 34H18z" fill={CRAN} /><rect x={52} y={6} width={74} height={36} fill={CREAM} /><rect x={62} y={14} width={16} height={14} fill={NAVY} /><rect x={86} y={14} width={16} height={14} fill={NAVY} />
      <rect x={104} y={-22} width={20} height={30} fill={DEEP} /><rect x={104} y={-16} width={20} height={7} fill={CRAN} /><circle cx={158} cy={30} r={11} fill="none" stroke={PINE} strokeWidth={6} /><circle cx={158} cy={20} r={3} fill={CRAN} />
    </g>
  </svg>; };
const Lights: React.FC = () => { const f = useCurrentFrame(); const cols = [CRAN, GOLD, "#3E9B74", CREAM];
  return <svg width={1080} height={130} style={{ position: "absolute", left: 0, top: 0 }}>
    <path d="M-10 18 Q270 110 540 40 T1090 22" fill="none" stroke={PINE} strokeWidth={5} />
    {Array.from({ length: 15 }, (_, i) => { const t = (i + 0.5) / 15, x = t * 1080, y = 30 + Math.sin(t * Math.PI * 2 + 0.6) * 26 + (t < 0.5 ? 26 : 0); const on = 0.55 + 0.45 * Math.sin(f / 7 + i * 1.700);
      return <g key={i}><circle cx={x} cy={y + 16} r={11} fill={cols[i % 4]} opacity={on} /><circle cx={x} cy={y + 16} r={22} fill={cols[i % 4]} opacity={on * 0.18} /></g>; })}
  </svg>; };

const INTRO = 104;                                 // frames before the video is full screen
const T = { build: 4, shake: 34, zoom: 52, open: 60, full: INTRO };
export const adventDuration = (day: number) => { const c = DAYS[day - 1].clip; return INTRO - T.open + (c ? c.to - c.from : 90) + T.open; };
export const Advent: React.FC<{ day: number }> = ({ day }) => {
  const f = useCurrentFrame(); const d = DAYS[day - 1], i = day - 1, r = rect(i); const cx = r.x + DW / 2, cy = r.y + DH / 2;
  const z = ease(f, T.zoom, T.full, Easing.bezier(0.6, 0, 0.15, 1)); const K = 1080 / DW;
  const open = ease(f, T.open, T.open + 24, Easing.bezier(0.4, 0, 0.2, 1));
  const shake = f >= T.shake && f < T.open ? Math.sin((f - T.shake) * 1.500) * 3.200 * (1 - ease(f, T.open - 8, T.open)) : 0;
  const glow = ease(f, T.shake - 6, T.shake + 6) * (1 - ease(f, T.open + 10, T.full));
  const lower = ease(f, T.full - 4, T.full + 10) * (1 - ease(f, T.full + 70, T.full + 84));
  return <AbsoluteFill style={{ background: DEEP, overflow: "hidden", fontFamily: "InterVar" }}>
    <style>{fonts}</style>
    <AbsoluteFill style={{ transformOrigin: `${cx}px ${cy}px`, transform: `translate(${(540 - cx) * z}px, ${(960 - cy) * z}px) scale(${1 + (K - 1) * z})` }}>
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${DEEP} 0%, ${NAVY} 55%, #1B3A55 100%)` }} />
      {Array.from({ length: 40 }, (_, k) => <div key={k} style={{ position: "absolute", left: rnd(k, 21) * 1080, top: rnd(k, 22) * 900, width: 4, height: 4, borderRadius: 2, background: CREAM, opacity: 0.25 + 0.5 * Math.abs(Math.sin(f / 18 + k)) }} />)}
      <Harbor /><Lights />
      <div style={{ position: "absolute", left: 0, right: 0, top: 118, textAlign: "center", color: CREAM, opacity: ease(f, 0, 10) }}>
        <div style={{ fontFamily: "Caveat", fontWeight: 600, fontSize: 64, color: GOLD, transform: "rotate(-3deg)" }}>Seacoast NH</div>
        <div style={{ fontFamily: "DMSerif", fontSize: 108, lineHeight: 0.98, marginTop: 2 }}>12 Days of<br />Small Business</div>
      </div>
      {DAYS.map((_, k) => { const rr = rect(k); const s = spring({ frame: f - T.build - k * 2, fps: ADVENT_FPS, config: { damping: 13, stiffness: 190, mass: 0.7 } }); const me = k === i;
        return <div key={k} style={{ position: "absolute", left: rr.x, top: rr.y, width: DW, height: DH, perspective: 900, transform: `translateY(${(1 - s) * 80}px) scale(${0.8 + 0.2 * s})`, opacity: Math.min(1, s * 1.600), zIndex: me ? 5 : 1 }}>
          {me ? <div style={{ position: "absolute", inset: -14, borderRadius: 24, background: GOLD, opacity: glow * (0.55 + 0.25 * Math.sin(f / 3)), filter: "blur(16px)" }} /> : null}
          {me ? <div style={{ position: "absolute", inset: 0, borderRadius: 14, overflow: "hidden", background: "#000" }}>
            {d.clip ? <Sequence from={T.open} layout="none"><OffthreadVideo src={staticFile(d.clip.file)} muted startFrom={d.clip.from} endAt={d.clip.to} style={{ width: "100%", height: "100%", objectFit: "cover" }} /></Sequence>
              : <div style={{ position: "absolute", inset: 0, background: PINE, color: CREAM, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "DMSerif", fontSize: 30, textAlign: "center" }}>your video<br />here</div>}
          </div> : null}
          <Door i={k} open={me ? open : 0} shake={me ? shake : 0} done={k < i} />
        </div>; })}
      <Snow />
    </AbsoluteFill>
    {d.clip && f >= T.full ? <Sequence from={T.open} layout="none"><OffthreadVideo src={staticFile(d.clip.file)} muted startFrom={d.clip.from} endAt={d.clip.to} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /></Sequence> : null}
    <Snow n={26} o={z * 0.9 * (1 - ease(f, T.full + 20, T.full + 50))} />
    <div style={{ position: "absolute", left: 60, right: 60, bottom: 250, opacity: lower, transform: `translateY(${(1 - lower) * 40}px)`, color: CREAM, textShadow: "0 3px 18px rgba(0,0,0,.7)" }}>
      <div style={{ display: "inline-block", background: CRAN, borderRadius: 12, padding: "8px 20px", fontWeight: 800, fontSize: 30, letterSpacing: 4 }}>DAY {day} OF 12</div>
      <div style={{ fontFamily: "DMSerif", fontSize: d.name.length > 16 ? 86 : 112, lineHeight: 1, marginTop: 14 }}>{d.name}</div>
      {d.town ? <div style={{ fontWeight: 700, fontSize: 36, letterSpacing: 3, marginTop: 10, textTransform: "uppercase" }}>{d.town}</div> : null}
    </div>
  </AbsoluteFill>; };
