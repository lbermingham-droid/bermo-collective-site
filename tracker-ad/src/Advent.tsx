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
const DW = 190, DH = 338, GAP = 4, GX = (1080 - (4 * DW + 3 * GAP)) / 2, GY = 500;
const rect = (i: number) => ({ x: GX + (i % 4) * (DW + GAP), y: GY + Math.floor(i / 4) * (DH + GAP) });
const DOOR_COL = [PINE, CREAM, NAVY, CREAM, CREAM, NAVY, PINE, CREAM, NAVY, PINE, CREAM, PINE];
const ICONS: React.ReactNode[] = [
  <path d="M12 2l2.6 6.2 6.7.5-5.1 4.4 1.6 6.6L12 16.200 6.200 19.700l1.600-6.600L2.700 8.700l6.700-.5z" />,                                   // star
  <path d="M12 2l5 7h-3l4 6h-3l4 6H5l4-6H6l4-6H7zM11 21h2v2h-2z" />,                                                                   // tree
  <><circle cx="12" cy="5" r="2.200" fill="none" strokeWidth="1.800" stroke="currentColor" /><path d="M12 7v14M5 13c0 5 3.500 8 7 8s7-3 7-8M8 11h8" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" /></>,   // anchor
  <path d="M12 2v20M3.300 7l17.400 10M20.700 7L3.300 17M12 5l-2-2M12 5l2-2M12 19l-2 2M12 19l2 2" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" />,   // snowflake
];
// A drawer front like a boxed advent calendar: matte deep green card, embossed cream numeral,
// a small caption under it and a half-moon thumb notch cut into the top edge.
const GREEN = "#1E4034", GREEN_D = "#142E25", IVORY = "#EADFC4";
const Door: React.FC<{ i: number; shine?: number }> = ({ i, shine = 0 }) =>
  <div style={{ position: "absolute", inset: 0, borderRadius: 3, background: `linear-gradient(155deg, #2a5546 0%, ${GREEN} 38%, ${GREEN_D} 100%)`, boxShadow: "inset 2px 2px 0 rgba(255,255,255,.16), inset -3px -4px 6px rgba(0,0,0,.45), 6px 8px 12px rgba(0,0,0,.55)", overflow: "hidden" }}>
    <div style={{ position: "absolute", inset: 0, backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence baseFrequency='.9' numOctaves='2' seed='4'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .5 0'/></filter><rect width='220' height='220' filter='url(%23n)'/></svg>")`, opacity: 0.16, mixBlendMode: "overlay" }} />
    <div style={{ position: "absolute", left: DW / 2 - 30, top: -30, width: 60, height: 60, borderRadius: 30, background: "#07110d", boxShadow: "inset 0 -5px 8px rgba(0,0,0,.9)" }} />
    <div style={{ position: "absolute", left: 0, right: 0, top: 108, textAlign: "center", fontFamily: "DMSerif", fontSize: 92, lineHeight: 1, color: shine > 0.02 ? `rgb(${234 + 21 * shine},${223 - 3 * shine},${196 - 60 * shine})` : IVORY, textShadow: `0 -1px 0 rgba(0,0,0,.55), 0 1.500px 0 rgba(255,255,255,.22), 0 0 ${26 * shine}px rgba(255,214,120,${shine})` }}>{i + 1}</div>
    <div style={{ position: "absolute", left: 0, right: 0, top: 206, textAlign: "center", fontFamily: "DMSerif", fontSize: 30, color: IVORY, opacity: 0.92, textShadow: "0 -1px 0 rgba(0,0,0,.5)" }}>December</div>
  </div>;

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

// ---- a real 3D calendar: a thick box in perspective, doors with an inside face, recessed compartments ----
const BOX = { x: GX - 34, y: GY - 34, w: 4 * DW + 3 * GAP + 68, h: 3 * DH + 2 * GAP + 68, d: 150 };
const Bokeh: React.FC = () => { const f = useCurrentFrame(); const cols = [GOLD, "#F2C879", CRAN, "#F7E3B0", "#3E9B74"];
  return <AbsoluteFill>{Array.from({ length: 34 }, (_, k) => { const r = 60 + rnd(k, 31) * 150; return <div key={k} style={{ position: "absolute", left: rnd(k, 32) * 1180 - 100, top: rnd(k, 33) * 1920 - 60, width: r, height: r, borderRadius: r, background: cols[k % cols.length], opacity: 0.1 + 0.12 * Math.abs(Math.sin(f / 30 + k)), filter: "blur(22px)" }} />; })}</AbsoluteFill>; };
const INTRO = 186;
const T = { build: 0, orb: 30, zin: 50, lift: 84, open: 98, zoom: 112, full: INTRO };
export const adventDuration = (day: number) => { const c = DAYS[day - 1].clip; return Math.max(INTRO + 30, T.open + (c ? c.to - c.from : 120)); };
export const Advent: React.FC<{ day: number }> = ({ day }) => {
  const f = useCurrentFrame(); const d = DAYS[day - 1], i = day - 1, r = rect(i); const cx = r.x + DW / 2, cy = r.y + DH / 2;
  const K = 1080 / DW, S1 = 2.300;                          // wide on all twelve first, then in to about three drawers across
  const drift = ease(f, T.zin, T.lift + 6, Easing.bezier(0.5, 0, 0.2, 1)); const z = ease(f, T.zoom, T.full, Easing.bezier(0.6, 0, 0.15, 1));
  const pick = ease(f, T.orb + 16, T.orb + 24);            // the chosen door lights up when the spark lands
  const S = 1 + (S1 - 1) * drift + (K - S1) * z; const c = 0.850 * drift + 0.150 * z;
  const open = ease(f, T.open, T.open + 40, Easing.bezier(0.35, 0, 0.2, 1));
  const lift = ease(f, T.lift, T.open, Easing.bezier(0.3, 0, 0.2, 1));
  const sway = Math.sin(f / 26) * 1.200 * (1 - drift); const ry = (-21 + 15 * drift + sway) * (1 - z), rx = (7 - 5 * drift) * (1 - z);
  const glow = ease(f, T.open, T.open + 24) * (1 - ease(z, 0.7, 1, Easing.linear));
  const title = ease(f, 4, 16) * (1 - ease(f, T.zin, T.zin + 14));
  const lower = ease(f, T.full - 4, T.full + 10) * (1 - ease(f, T.full + 70, T.full + 84));
  return <AbsoluteFill style={{ background: "#0a0806", overflow: "hidden", fontFamily: "InterVar" }}>
    <style>{fonts}</style>
    <AbsoluteFill style={{ transformOrigin: `${cx}px ${cy}px`, transform: `translate(${(540 - cx) * c}px, ${(960 - cy) * c}px) scale(${S})` }}>
      <AbsoluteFill style={{ background: "radial-gradient(90% 60% at 50% 40%, #3a2a1c 0%, #140e09 70%)" }} />
      <AbsoluteFill style={{ perspective: 2200, perspectiveOrigin: `${cx}px ${cy}px` }}>
        <AbsoluteFill style={{ transformStyle: "preserve-3d", transformOrigin: `${cx}px ${cy}px`, transform: `rotateX(${rx}deg) rotateY(${ry}deg)` }}>
          <div style={{ position: "absolute", left: BOX.x + BOX.w - BOX.d / 2, top: BOX.y, width: BOX.d, height: BOX.h, background: "linear-gradient(90deg,#16352b,#0a1914)", transform: `translateZ(${-BOX.d / 2}px) rotateY(90deg)` }} />
          <div style={{ position: "absolute", left: BOX.x + 40, top: BOX.y + BOX.h - 30, width: BOX.w, height: 120, borderRadius: "50%", background: "rgba(0,0,0,.85)", filter: "blur(40px)", transform: `translateZ(${-BOX.d}px)` }} />
          <div style={{ position: "absolute", left: BOX.x - BOX.d / 2, top: BOX.y, width: BOX.d, height: BOX.h, background: "#0e2019", transform: `translateZ(${-BOX.d / 2}px) rotateY(90deg)` }} />
          <div style={{ position: "absolute", left: BOX.x, top: BOX.y, width: BOX.w, height: BOX.h, background: "#b8975a", boxShadow: "0 60px 120px rgba(0,0,0,.8)" }} />
          {DAYS.map((_, k) => { const rr = rect(k); const me = k === i;
            return <div key={k} style={{ position: "absolute", left: rr.x, top: rr.y, width: DW, height: DH, transformStyle: "preserve-3d" }}>
              <div style={{ position: "absolute", inset: 0, background: "#060d0a", boxShadow: "inset 10px 12px 22px rgba(0,0,0,.95)", overflow: "hidden" }}>
                {me && d.clip ? <Sequence from={T.open} layout="none"><div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: 1080 * DH / DW, transform: `scale(${DW / 1080})`, transformOrigin: "0 0", willChange: "transform" }}><OffthreadVideo src={staticFile(d.clip.file)} muted startFrom={d.clip.from} endAt={d.clip.to} style={{ width: "100%", height: "100%", objectFit: "cover" }} /></div></Sequence> : null}
                {me && !d.clip ? <div style={{ position: "absolute", inset: 0, background: "#3a2a1c", color: IVORY, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "DMSerif", fontSize: 28, textAlign: "center" }}>your video<br />here</div> : null}
                {me ? <div style={{ position: "absolute", inset: 0, boxShadow: `inset 0 0 0 ${3 * (1 - z)}px #c9a45a, inset 8px 10px 20px rgba(0,0,0,${0.6 * (1 - z)})` }} /> : null}
              </div>
              {me ? <div style={{ position: "absolute", inset: -30, background: "#ffd98a", opacity: Math.max(glow * 0.22, pick * 0.45 * (1 - glow)), filter: "blur(30px)", transform: "translateZ(1px)" }} /> : null}
              {me ? <div style={{ position: "absolute", inset: -5, boxShadow: `inset 0 0 0 5px rgba(255,226,160,${glow}), 0 0 18px rgba(255,214,130,${glow})`, transform: "translateZ(1.500px)", pointerEvents: "none" }} /> : null}
              {me ? Array.from({ length: 26 }, (_, n) => { const t = Math.max(0, f - T.open - n * 1.200); const life = Math.min(1, t / 46); const a = rnd(n, 41) * Math.PI * 2, dist = 30 + life * (90 + rnd(n, 42) * 170), sz = 3 + rnd(n, 43) * 5;
                return <div key={n} style={{ position: "absolute", left: DW / 2 + Math.cos(a) * dist * 0.8, top: DH / 2 + Math.sin(a) * dist - life * 30, width: sz, height: sz, borderRadius: sz, background: "#ffe6a8", boxShadow: "0 0 8px #ffd27a", opacity: (t > 0 ? 1 : 0) * (1 - life) * (1 - z), transform: "translateZ(30px)" }} />; }) : null}
              <div style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", transformOrigin: "0% 50%", transform: `translateZ(${(me ? lift * 30 : 0) + 4 + rnd(k, 61) * 9}px) rotateY(${me ? -open * 118 : 0}deg)`, boxShadow: me ? `${10 * lift}px ${14 * lift}px ${30 * lift}px rgba(0,0,0,${0.6 * lift})` : "none" }}>
                <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden" }}><Door i={k} shine={Math.max(Math.max(0, 1 - Math.abs(f - (10 + ((k % 4) + Math.floor(k / 4)) * 3.500)) / 7), me ? pick * (1 - open) : 0)} /></div>
                <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", transform: "translateZ(-10px) rotateY(180deg)", background: "linear-gradient(90deg,#b9a57e,#d8c7a2)" }} />
                <div style={{ position: "absolute", left: DW - 5, top: 0, width: 10, height: DH, background: "#cdbb95", transform: "translateZ(-5px) rotateY(90deg)" }} />
              </div>
            </div>; })}
          {/* studio light across the face */}
          <div style={{ position: "absolute", left: BOX.x, top: BOX.y, width: BOX.w, height: BOX.h, transform: "translateZ(4px)", background: "linear-gradient(115deg, rgba(255,226,170,.16) 0%, transparent 38%, transparent 62%, rgba(0,0,0,.34) 100%)", pointerEvents: "none" }} />
        </AbsoluteFill>
      </AbsoluteFill>
    </AbsoluteFill>
    <AbsoluteFill style={{ background: "radial-gradient(75% 60% at 50% 48%, transparent 40%, rgba(0,0,0,.6) 100%)", opacity: 1 - z }} />
    <Snow n={34} o={0.55 * (1 - z)} />
    {Array.from({ length: 46 }, (_, n) => { const tw = 0.5 + 0.5 * Math.sin(f / 5 + n * 2.300); const sz = 3 + rnd(n, 51) * 6;
      return <div key={n} style={{ position: "absolute", left: 90 + rnd(n, 52) * 900 + Math.sin(f / 30 + n) * 16, top: 420 + rnd(n, 53) * 1240 - f * (0.300 + rnd(n, 54) * 0.500), width: sz, height: sz, borderRadius: sz, background: "#ffe6a8", boxShadow: "0 0 10px #ffd27a", opacity: tw * 0.8 * ease(f, 2, 14) * (1 - drift) }} />; })}
    <div style={{ position: "absolute", left: -300 + ease(f, 6, 40, Easing.inOut(Easing.ease)) * 1500, top: 380, width: 260, height: 1300, transform: "skewX(-18deg)", background: "linear-gradient(90deg, transparent, rgba(255,232,170,.20), transparent)", opacity: 1 - drift, mixBlendMode: "screen" }} />
    {Array.from({ length: 12 }, (_, n) => { const t = ease(f - n * 1.300, T.orb, T.orb + 18, Easing.bezier(0.4, 0, 0.2, 1)); const x = 540 + (cx - 540) * t + Math.sin(t * Math.PI) * 190, y = 330 + (cy - 330) * t - Math.sin(t * Math.PI) * 60; const sz = Math.max(4, 26 - n * 2);
      return <div key={n} style={{ position: "absolute", left: x - sz / 2, top: y - sz / 2, width: sz, height: sz, borderRadius: sz, background: "#fff3cf", boxShadow: `0 0 ${sz}px ${sz / 3}px #ffd27a`, opacity: (f >= T.orb + n * 1.300 ? 1 : 0) * (1 - ease(f, T.orb + 20, T.orb + 30)) * (1 - n / 14) }} />; })}
    <div style={{ position: "absolute", left: 0, right: 0, top: 170, textAlign: "center", color: IVORY, opacity: title, textShadow: "0 4px 26px rgba(0,0,0,.9), 0 0 60px rgba(0,0,0,.8)" }}>
      <div style={{ fontFamily: "Caveat", fontWeight: 600, fontSize: 66, color: "#E3B34B", transform: "rotate(-3deg)" }}>Seacoast NH</div>
      <div style={{ fontFamily: "DMSerif", fontSize: 112, lineHeight: 0.98 }}>12 Days of<br />Small Business</div>
    </div>
    {/* a sharp flat copy of the video takes over inside the opening as the camera pushes in (the 3D copy goes soft when enlarged) */}
    {d.clip && z > 0.2 ? <div style={{ position: "absolute", left: cx + (540 - cx) * c - DW * S / 2, top: cy + (960 - cy) * c - DH * S / 2, width: DW * S, height: DH * S, overflow: "hidden", opacity: ease(z, 0.2, 0.42, Easing.linear) }}>
      <Sequence from={T.open} layout="none"><OffthreadVideo src={staticFile(d.clip.file)} muted startFrom={d.clip.from} endAt={d.clip.to} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} /></Sequence></div> : null}
    <div style={{ position: "absolute", left: 60, right: 60, bottom: 250, opacity: lower, transform: `translateY(${(1 - lower) * 40}px)`, color: IVORY, textShadow: "0 3px 18px rgba(0,0,0,.7)" }}>
      <div style={{ display: "inline-block", background: GREEN, borderRadius: 8, padding: "8px 20px", fontWeight: 800, fontSize: 30, letterSpacing: 4 }}>DAY {day} OF 12</div>
      <div style={{ fontFamily: "DMSerif", fontSize: d.name.length > 16 ? 86 : 112, lineHeight: 1, marginTop: 14 }}>{d.name}</div>
      {d.town ? <div style={{ fontWeight: 700, fontSize: 36, letterSpacing: 3, marginTop: 10, textTransform: "uppercase" }}>{d.town}</div> : null}
    </div>
  </AbsoluteFill>; };
