import React from "react";
import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, interpolateColors, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";

// "Support Locals Month" reel, 1080 x 1920, from her footage (public/clips/shop.mp4,
// gitignored) re-cut into her order. Second pass, her notes:
//  - intro font like her original (rounded heavy, white, easy to read)
//  - no bold yellow; names are white, smaller, and LAYERED: they pop out from
//    behind the subject (Little Rad Kid, Wear House clothes, the Stroll cup)
//  - when the shop's page scrolls, the name stays put: the page slides OVER it
//    but the shop's photos and text pass over the name (darken blend), and it is
//    gone before the last page
//  - Stroll: the name grows out from both sides of the cup
//  - Garrison / Earth Eagle / Moose: the big name flies onto the printed name in
//    the photo (sign, sticker, glass) and becomes it
export const SHOP_FPS = 30;
const M = 70;
const fonts = `@font-face{font-family:Anton;src:url(${staticFile("fonts/anton.woff2")}) format("woff2")}
@font-face{font-family:Caveat;font-weight:600;src:url(${staticFile("fonts/caveat-600.woff2")}) format("woff2")}
@font-face{font-family:Baloo;font-weight:800;src:url(${staticFile("fonts/baloo2-800.woff2")}) format("woff2")}
@font-face{font-family:InterVar;font-weight:100 900;src:url(${staticFile("fonts/inter-var.woff2")}) format("woff2")}`;
const CREAM = "#FFF4DC", YEL = "#F5DD4B";
const MATTES: [number, number][] = [[0, 57], [57, 84], [168, 216], [216, 246]];
const hasMatte = (n: number) => MATTES.some(([a, b]) => n >= a && n < b);
const pad4 = (n: number) => String(n).padStart(4, "0");
const ease = (f: number, a: number, b: number, e = Easing.bezier(0.2, 0.8, 0.2, 1)) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const useSp = (at: number, stiff = 200, damp = 16) => { const f = useCurrentFrame(); const { fps } = useVideoConfig(); return spring({ frame: f - at, fps, config: { damping: damp, stiffness: stiff, mass: 0.7 } }); };

// ---- footage -------------------------------------------------------------------
type Shot = { from: number; to: number; rate: number };
// Plays source frames [from, to). `behind` sits between the footage and the cut-out subject
// (only on frames that have a cutout); `front` sits over everything.
const Clip: React.FC<{ s: Shot; len: number; behind?: React.ReactNode; front?: React.ReactNode; dim?: number; enter?: boolean; shift?: number }> = ({ s, len, behind, front, dim = 0.14, enter = true, shift = 0 }) => {
  const f = useCurrentFrame(); const src = Math.min(s.to - 1, Math.floor(s.from + f * s.rate));
  const punch = 1 + (enter ? 0.07 * (1 - ease(f, 0, 9)) : 0) + 0.03 * (f / len); const out = ease(f, len - 5, len);
  return <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
    <AbsoluteFill style={{ transform: `scale(${punch + out * 0.05})`, filter: `blur(${out * 6}px)` }}>
      <OffthreadVideo src={staticFile("clips/shop.mp4")} muted startFrom={s.from} playbackRate={s.rate} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `translateY(${shift}px)` }} />
      <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(0,0,0,${dim + 0.2}) 0%, rgba(0,0,0,${dim}) 40%, rgba(0,0,0,${dim + 0.22}) 100%)` }} />
      {behind}
      {behind && hasMatte(src) ? <Img src={staticFile(`mattes/shop/${pad4(src)}.webp`)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: `translateY(${shift}px)` }} /> : null}
      {front}
    </AbsoluteFill>
  </AbsoluteFill>;
};
// A still photo with a slow zoom anchored on (ox, oy), so a target point in it never moves.
const Still: React.FC<{ n: number; len: number; ox: number; oy: number; children?: React.ReactNode }> = ({ n, len, ox, oy, children }) => {
  const f = useCurrentFrame(); const z = 1 + 0.06 * (1 - ease(f, 0, 9)) + 0.03 * (f / len); const out = ease(f, len - 5, len);
  return <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
    <AbsoluteFill style={{ transform: `scale(${z + out * 0.05})`, transformOrigin: `${ox}px ${oy}px`, filter: `blur(${out * 6}px)` }}>
      <Img src={staticFile(`clips/shop-${n}.jpg`)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.34) 0%, rgba(0,0,0,.12) 40%, rgba(0,0,0,.3) 100%)" }} />
      {children}
    </AbsoluteFill>
  </AbsoluteFill>;
};

// ---- type ----------------------------------------------------------------------
// One word in a box, stretched to fill it (Anton, condensed caps).
const Fit: React.FC<{ t: string; color: string; font?: string }> = ({ t, color, font = "Anton" }) =>
  <svg viewBox="0 0 1000 200" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}>
    <text x={0} y={186} textLength={1000} lengthAdjust="spacingAndGlyphs" style={{ fontFamily: font, fontSize: 250, fill: color }}>{t}</text>
  </svg>;
type Box = { x: number; y: number; w: number; h: number; r?: number };
// A name that rises into place in box `a`, then (optionally) flies onto box `b` and dissolves into it.
const Name: React.FC<{ t: string; a: Box; b?: Box; at: number; land?: number; color?: string; to?: string; blend?: boolean; fade?: [number, number] }> = ({ t, a, b, at, land = 0, color = "#fff", to, blend, fade }) => {
  const f = useCurrentFrame(); const s = useSp(at); const k = b ? ease(f, land, land + 16, Easing.bezier(0.6, 0, 0.2, 1)) : 0;
  const box = b ? { x: interpolate(k, [0, 1], [a.x, b.x]), y: interpolate(k, [0, 1], [a.y, b.y]), w: interpolate(k, [0, 1], [a.w, b.w]), h: interpolate(k, [0, 1], [a.h, b.h]), r: interpolate(k, [0, 1], [a.r || 0, b.r || 0]) } : { ...a, r: a.r || 0 };
  const merged = b ? ease(f, land + 12, land + 24) : 0;
  const fo = fade ? 1 - ease(f, fade[0], fade[1]) : 1;
  return <div style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, transform: `translateY(${(1 - s) * 60}px) rotate(${box.r}deg) scaleY(${0.8 + 0.2 * s})`, transformOrigin: "50% 100%",
    opacity: Math.min(1, s * 1.7) * (1 - merged) * fo, mixBlendMode: blend ? "darken" : "normal" }}>
    <Fit t={t} color={to ? interpolateColors(Math.max(k, 0), [0, 1], [color, to]) : color} />
  </div>;
};
const Script: React.FC<{ t: string; x?: number; y: number; at: number; size?: number; rot?: number; out?: number }> = ({ t, x = M + 6, y, at, size = 96, rot = -4, out }) => {
  const f = useCurrentFrame(); const k = ease(f, at, at + 12); const o = out ? 1 - ease(f, out, out + 8) : 1;
  return <div style={{ position: "absolute", left: x, top: y, padding: "10px 24px 26px 6px", fontFamily: "Caveat", fontWeight: 600, fontSize: size, lineHeight: 1.1, color: "#fff", transform: `rotate(${rot}deg)`, clipPath: `inset(0 ${100 - k * 100}% 0 0)`, opacity: o, textShadow: "0 3px 14px rgba(0,0,0,.5)", whiteSpace: "nowrap" }}>{t}</div>;
};
const Tag: React.FC<{ t: string; y: number; at: number; size?: number; color?: string }> = ({ t, y, at, size = 38, color = "#fff" }) => {
  const f = useCurrentFrame(); const k = ease(f, at, at + 10);
  return <div style={{ position: "absolute", left: M, right: M, top: y, textAlign: "center", fontFamily: "InterVar", fontWeight: 800, fontSize: size, letterSpacing: size * 0.14, textTransform: "uppercase", color, opacity: k, transform: `translateY(${(1 - k) * 18}px)`, textShadow: "0 2px 16px rgba(0,0,0,.65)" }}>{t}</div>;
};
const W = 1080 - M * 2;

// ---- 1. Little Rad Kid: pops from behind him, then the shop page scrolls over it ----
// source 57-84 the kid (cutouts), 84-168 the shop page scrolling (white), 168-216 a product page
const LRK = 159;
// The kid shot is moved down 150 px so the name can rise from behind him to sit fully above his beanie.
const LittleRadKid: React.FC = () => { const f = useCurrentFrame(); const kid = f < 27;
  const rise = ease(f, 2, 22, Easing.bezier(0.2, 0.9, 0.25, 1));
  const name = (behind: boolean) => <div style={{ position: "absolute", inset: 0, transform: `translateY(${(1 - rise) * 330}px)` }}>
    <Name t="LITTLE RAD KID" a={{ x: M + 30, y: 210, w: W - 60, h: 132 }} at={2} color={YEL} blend={!behind && !kid} fade={[92, 108]} />
  </div>;
  // while he is on screen the name starts behind him and rises clear; once the shop page shows,
  // it stays put and the page's photos and text pass over it (darken), then it fades out
  return <Clip s={{ from: 57, to: 216, rate: 1 }} len={LRK} shift={kid ? 150 : 0} behind={kid && rise < 0.98 ? name(true) : undefined} front={<>
    {kid && rise < 0.98 ? null : name(false)}
    <Script t="first stop" x={640} y={330} at={16} out={92} size={80} rot={-6} />
    <Tag t="Kids' clothing · shop online" y={1560} at={12} />
  </>} />; };

// ---- 2. Stroll Café: the name grows out from both sides of the cup ----
const STROLL = 71 + 74;
const StrollCup: React.FC = () => { const f = useCurrentFrame();
  const k = ease(f, 3, 22, Easing.bezier(0.2, 0.9, 0.2, 1)), up = ease(f, 26, 44, Easing.bezier(0.5, 0, 0.2, 1));
  // cup is x 392-837, lid top y 837: the word grows out from behind it, then lifts clear above the lid
  const w = interpolate(k, [0, 1], [360, 900]), cx = 614, y = interpolate(up, [0, 1], [930, 600]), behind = up < 0.5;
  const word = <div style={{ position: "absolute", left: cx - w / 2, top: y, width: w, height: 210, opacity: ease(f, 2, 7) }}><Fit t="STROLL" color={YEL} /></div>;
  return <Clip s={{ from: 0, to: 57, rate: 0.8 }} len={71} behind={behind ? word : undefined}
    front={<>{behind ? null : word}<Script t="coffee at" x={600} y={800} at={30} size={80} rot={-6} /><Tag t="Café & wine bar" y={1330} at={30} /></>} />; };
const StrollMenu: React.FC = () => <Clip s={{ from: 309, to: 402, rate: 1.25 }} len={74} enter={false} front={<>
  <Name t="STROLL CAFÉ" a={{ x: M + 60, y: 250, w: W - 120, h: 130 }} at={2} color={YEL} />
  <Tag t="Portsmouth, NH" y={430} at={8} /></>} />;

// ---- 3. Wear House: behind the clothes, then out in front, then the page scrolls over it ----
// source 216-246 clothes (cutouts), 246-309 the shop's Instagram scrolling (white)
const WEAR = 116;
const WearHouse: React.FC = () => { const f = useCurrentFrame(); const page = f >= 38;
  // starts behind the jacket (left), slides right and out past the clothes; in front from frame 16
  const out = ease(f, 2, 24, Easing.bezier(0.2, 0.9, 0.25, 1)), front = f >= 16;
  const name = <div style={{ position: "absolute", inset: 0, transform: `translateX(${(1 - out) * -380}px)` }}>
    <Name t="WEAR HOUSE" a={{ x: M + 60, y: 470, w: W - 120, h: 150 }} at={2} color={YEL} blend={page} fade={[96, 110]} />
  </div>;
  return <Clip s={{ from: 216, to: 309, rate: 0.8 }} len={WEAR} behind={front ? undefined : name} front={<>
    {front ? name : null}
    <Script t="then shop" x={540} y={612} at={18} out={96} size={80} rot={-6} />
    <Tag t="Consignment · Portsmouth, NH" y={1560} at={12} />
  </>} />; };

// ---- 4-6. the bars: the big name flies onto the printed name in the photo ----
const BAR = 78;
const Garrison: React.FC = () => <Still n={492} len={BAR} ox={980} oy={360}>
  {/* the sign "GARRISON / CITY / BEERWORKS", cut off by the right edge: lines at x 895, 104 px apart */}
  <Name t="GARRISON" a={{ x: M, y: 640, w: W, h: 200 }} b={{ x: 896, y: 232, w: 340, h: 86 }} at={2} land={30} to="#2a2a2a" />
  <Name t="CITY" a={{ x: M + 200, y: 860, w: W - 400, h: 200 }} b={{ x: 896, y: 336, w: 150, h: 86 }} at={6} land={33} to="#2a2a2a" />
  <Name t="BEERWORKS" a={{ x: M, y: 1080, w: W, h: 200 }} b={{ x: 896, y: 440, w: 380, h: 86 }} at={10} land={36} to="#2a2a2a" />
  <Script t="beers at" y={520} at={0} out={30} />
  <Tag t="Dover, NH" y={1600} at={44} />
</Still>;
const EarthEagle: React.FC = () => <Still n={420} len={BAR} ox={354} oy={1312}>
  {/* the sticker: EARTH x 168-518, y 1184-1322; EAGLE x 199-529, y 1296-1447; tilted about -10 deg */}
  <Name t="EARTH" a={{ x: M + 60, y: 330, w: W - 120, h: 260 }} b={{ x: 168, y: 1196, w: 350, h: 116, r: -10 }} at={2} land={30} to="#F3E4DA" />
  <Name t="EAGLE" a={{ x: M + 60, y: 612, w: W - 120, h: 260 }} b={{ x: 199, y: 1318, w: 330, h: 116, r: -10 }} at={6} land={33} to="#F3E4DA" />
  <Script t="trivia night" y={214} at={0} out={30} />
  <Tag t="Somersworth, NH" y={1640} at={44} /><Tag t="Trivia Wednesdays" y={1706} at={50} size={44} color={CREAM} />
</Still>;
const Moose: React.FC = () => <Still n={456} len={BAR} ox={515} oy={790}>
  {/* the glass logo: THIRSTY x 443-583, y 687-745; MOOSE x 454-575, y 821-886 */}
  <Name t="THIRSTY" a={{ x: M, y: 980, w: W, h: 230 }} b={{ x: 445, y: 690, w: 138, h: 54, r: -4 }} at={2} land={30} to="#1c1c1c" />
  <Name t="MOOSE" a={{ x: M + 60, y: 1232, w: W - 120, h: 230 }} b={{ x: 456, y: 824, w: 120, h: 60 }} at={6} land={33} to="#1c1c1c" />
  <Script t="or on Tuesdays" y={870} at={0} out={30} />
  <Tag t="Dover, NH" y={1600} at={44} /><Tag t="Trivia Tuesdays" y={1666} at={50} size={44} color={CREAM} />
</Still>;

// ---- intro + end -----------------------------------------------------------------
const INTRO = 84, END = 120;
const Round: React.FC<{ t: string; y: number; at: number; size: number }> = ({ t, y, at, size }) => { const s = useSp(at, 180, 15);
  return <div style={{ position: "absolute", left: 0, right: 0, top: y, textAlign: "center", fontFamily: "Baloo", fontWeight: 800, fontSize: size, lineHeight: 1, color: "#fff", letterSpacing: -size * 0.02, opacity: Math.min(1, s * 1.6), transform: `translateY(${(1 - s) * 40}px) scale(${0.92 + 0.08 * s})`, textShadow: "0 4px 22px rgba(0,0,0,.45)" }}>{t}</div>; };
const Intro: React.FC = () => <Clip s={{ from: 510, to: 570, rate: 0.7 }} len={INTRO} dim={0.28} front={<>
  <Tag t="Shop small" y={250} at={0} size={32} />
  <Name t="SUPPORT" a={{ x: M, y: 320, w: W, h: 230 }} at={3} />
  <Name t="SMALL" a={{ x: M, y: 568, w: W, h: 230 }} at={7} />
  <Name t="BUSINESS" a={{ x: M, y: 816, w: W, h: 230 }} at={11} />
  <Name t="MONTH" a={{ x: M, y: 1064, w: W, h: 230 }} at={15} />
  <Tag t="6 Seacoast spots to love this month" y={1340} at={26} size={30} /></>} />;
const LIST: [string, string][] = [["Little Rad Kid", "Online"], ["Stroll Café", "Portsmouth"], ["Wear House", "Portsmouth"], ["Garrison City Beerworks", "Dover"], ["Earth Eagle", "Somersworth"], ["Thirsty Moose", "Dover"]];
const End: React.FC = () => { const f = useCurrentFrame();
  return <Clip s={{ from: 510, to: 570, rate: 0.5 }} len={END + 6} dim={0.45} front={<>
    <Tag t="Shop small" y={240} at={0} size={32} />
    <Name t="SUPPORT SMALL BUSINESS" a={{ x: M, y: 300, w: W, h: 150 }} at={2} />
    <div style={{ position: "absolute", left: M, right: M, top: 520, fontFamily: "InterVar", color: "#fff", textShadow: "0 2px 14px rgba(0,0,0,.6)" }}>
      {LIST.map(([n, town], i) => { const k = ease(f, 10 + i * 4, 20 + i * 4); return <div key={n} style={{ display: "flex", alignItems: "baseline", gap: 22, padding: "16px 0", borderBottom: i < LIST.length - 1 ? "2px solid rgba(255,255,255,.22)" : "none", opacity: k, transform: `translateX(${(1 - k) * -40}px)` }}>
        <span style={{ fontFamily: "Anton", fontSize: 48, width: 46, color: YEL }}>{i + 1}</span>
        <span style={{ fontSize: 46, fontWeight: 800, letterSpacing: -0.8, flex: 1 }}>{n}</span>
        <span style={{ fontSize: 34, fontWeight: 600, opacity: 0.85 }}>{town}</span>
      </div>; })}
    </div>
    <Tag t="Trivia · Moose Tue · Earth Eagle Wed" y={1260} at={40} size={30} color={CREAM} />
    <Script t="share it & shop small this week" x={M} y={1400} at={48} size={62} rot={-3} />
  </>} />; };

const PARTS: [React.FC, number][] = [[Intro, INTRO], [LittleRadKid, LRK], [StrollCup, 71], [StrollMenu, 74], [WearHouse, WEAR], [Garrison, BAR], [EarthEagle, BAR], [Moose, BAR], [End, END]];
export const SHOP_DURATION = PARTS.reduce((a, p) => a + p[1], 0);
export const ShopSmall: React.FC = () => { let at = 0;
  return <AbsoluteFill style={{ background: "#000" }}>
    <style>{fonts}</style>
    {PARTS.map(([P, len], i) => { const from = at; at += len; return <Sequence key={i} from={from} durationInFrames={len} layout="none"><P /></Sequence>; })}
  </AbsoluteFill>; };
