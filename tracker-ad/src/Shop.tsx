import React from "react";
import { AbsoluteFill, Img, OffthreadVideo, Sequence, interpolate, interpolateColors, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";

// "Support Small Business Month" reel, 1080 x 1920, from her footage
// (public/clips/shop.mp4, gitignored) re-cut into her order.
//
// FOURTH PASS. The third was "a giant glitch". Rules that fix it:
//  1. A name NEVER changes layer while it overlaps the subject. It stays behind the
//     cutout for the whole move and ends clear of the subject (above his beanie,
//     above the cup lid, above the mannequins). No pops.
//  2. Hero shots are slowed so each move has about two seconds.
//  3. Page scroll = real layering: the white page background is keyed out of those
//     frames (mattes/shop/NNNN.webp for source 84-168 and 246-309), so the name sits
//     under the shop's photos and text, then fades before the last page.
//  4. No punch-ins, no blur transitions. One slow zoom per shot, straight cuts.
//  5. Opening in the rounded font she liked, white. Names yellow. No black text.
//  6. Garrison / Earth Eagle / Moose (names landing on the printed names) unchanged:
//     she liked those.
export const SHOP_FPS = 30;
const M = 70, W = 1080 - M * 2;
const YEL = "#F5DD4B", CREAM = "#FFF4DC";
const fonts = `@font-face{font-family:Anton;src:url(${staticFile("fonts/anton.woff2")}) format("woff2")}
@font-face{font-family:Caveat;font-weight:600;src:url(${staticFile("fonts/caveat-600.woff2")}) format("woff2")}
@font-face{font-family:Baloo;font-weight:800;src:url(${staticFile("fonts/baloo2-800.woff2")}) format("woff2")}
@font-face{font-family:InterVar;font-weight:100 900;src:url(${staticFile("fonts/inter-var.woff2")}) format("woff2")}`;
// source frames that have a cutout: subject mattes (rembg) and keyed page frames (white removed)
const MATTES: [number, number][] = [[0, 57], [57, 84], [84, 168], [216, 246], [246, 309]];
const hasMatte = (n: number) => MATTES.some(([a, b]) => n >= a && n < b);
const pad4 = (n: number) => String(n).padStart(4, "0");
const ease = (f: number, a: number, b: number, e = Easing.bezier(0.2, 0.8, 0.2, 1)) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
const useSp = (at: number, stiff = 200, damp = 18) => { const f = useCurrentFrame(); const { fps } = useVideoConfig(); return spring({ frame: f - at, fps, config: { damping: damp, stiffness: stiff, mass: 0.7 } }); };

// ---- footage -------------------------------------------------------------------
type Shot = { from: number; to: number; rate: number };
// `behind` sits between the footage and its cutout; `front` over everything.
// `shift` moves the footage and cutout down (the gap is filled with a blurred copy).
const Clip: React.FC<{ s: Shot; len: number; behind?: React.ReactNode; front?: React.ReactNode; dim?: number; shift?: number; zoom?: boolean }> = ({ s, len, behind, front, dim = 0.12, shift = 0, zoom = true }) => {
  const f = useCurrentFrame(); const src = Math.min(s.to - 1, Math.floor(s.from + f * s.rate));
  const z = zoom ? 1 + 0.035 * (f / len) : 1; const vid: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" };
  return <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
    <AbsoluteFill style={{ transform: `scale(${z})` }}>
      {shift ? <OffthreadVideo src={staticFile("clips/shop.mp4")} muted startFrom={s.from} playbackRate={s.rate} style={{ ...vid, transform: "scale(1.25)", filter: "blur(60px) brightness(.32) saturate(.4)" }} /> : null}
      <OffthreadVideo src={staticFile("clips/shop.mp4")} muted startFrom={s.from} playbackRate={s.rate} style={{ ...vid, transform: `translateY(${shift}px)` }} />
      <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(0,0,0,${dim + 0.2}) 0%, rgba(0,0,0,${dim}) 38%, rgba(0,0,0,${dim + 0.2}) 100%)` }} />
      {behind}
      {behind && hasMatte(src) ? <Img src={staticFile(`mattes/shop/${pad4(src)}.webp`)} style={{ ...vid, transform: `translateY(${shift}px)` }} /> : null}
    </AbsoluteFill>
    {front}
  </AbsoluteFill>;
};
const Still: React.FC<{ n: number; len: number; ox: number; oy: number; fadeIn?: number; children?: React.ReactNode }> = ({ n, len, ox, oy, fadeIn = 0, children }) => {
  const f = useCurrentFrame(); const z = 1 + 0.04 * (f / len);
  return <AbsoluteFill style={{ background: fadeIn ? "transparent" : "#000", overflow: "hidden", opacity: fadeIn ? ease(f, 0, fadeIn, Easing.inOut(Easing.ease)) : 1 }}>
    <AbsoluteFill style={{ transform: `scale(${z})`, transformOrigin: `${ox}px ${oy}px` }}>
      <Img src={staticFile(`clips/shop-${n}.jpg`)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.34) 0%, rgba(0,0,0,.12) 40%, rgba(0,0,0,.3) 100%)" }} />
      {children}
    </AbsoluteFill>
  </AbsoluteFill>;
};

const Photo: React.FC<{ n: number; len: number; z0?: number; z1?: number; ox?: number; oy?: number; matte?: boolean; behind?: React.ReactNode; front?: React.ReactNode }> = ({ n, len, z0 = 1, z1 = 1.045, ox = 540, oy = 960, matte, behind, front }) => {
  const f = useCurrentFrame(); const z = interpolate(f, [0, len], [z0, z1]); const im: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" };
  return <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
    <AbsoluteFill style={{ transform: `scale(${z})`, transformOrigin: `${ox}px ${oy}px` }}>
      <Img src={staticFile(`clips/shop-${n}.jpg`)} style={im} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.32) 0%, rgba(0,0,0,.12) 38%, rgba(0,0,0,.32) 100%)" }} />
      {behind}
      {matte ? <Img src={staticFile(`mattes/shop/${pad4(n)}.webp`)} style={im} /> : null}
      {front}
    </AbsoluteFill>
  </AbsoluteFill>;
};

// ---- type ----------------------------------------------------------------------
const Fit: React.FC<{ t: string; color: string }> = ({ t, color }) =>
  <svg viewBox="0 0 1000 200" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}>
    <text x={0} y={186} textLength={1000} lengthAdjust="spacingAndGlyphs" style={{ fontFamily: "Anton", fontSize: 250, fill: color }}>{t}</text>
  </svg>;
type Box = { x: number; y: number; w: number; h: number; r?: number };
// A name held in a box. Plain: no entrance of its own (the caller moves it).
const Held: React.FC<{ t: string; box: Box; color?: string; opacity?: number }> = ({ t, box, color = YEL, opacity = 1 }) =>
  <div style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, opacity }}><Fit t={t} color={color} /></div>;
// A name that springs in at box `a`, then flies onto box `b` and dissolves into it (the bars).
const Fly: React.FC<{ t: string; a: Box; b: Box; at: number; land: number; to: string }> = ({ t, a, b, at, land, to }) => {
  const f = useCurrentFrame(); const s = useSp(at); const k = ease(f, land, land + 16, Easing.bezier(0.6, 0, 0.2, 1));
  const L = (p: number, q: number) => interpolate(k, [0, 1], [p, q]); const merged = ease(f, land + 12, land + 24);
  return <div style={{ position: "absolute", left: L(a.x, b.x), top: L(a.y, b.y), width: L(a.w, b.w), height: L(a.h, b.h), transform: `translateY(${(1 - s) * 60}px) rotate(${L(0, b.r || 0)}deg)`, transformOrigin: "50% 100%", opacity: Math.min(1, s * 1.7) * (1 - merged) }}>
    <Fit t={t} color={interpolateColors(k, [0, 1], ["#ffffff", to])} />
  </div>;
};
const Script: React.FC<{ t: string; x?: number; y: number; at: number; size?: number; rot?: number; out?: number; color?: string }> = ({ t, x = M + 6, y, at, size = 80, rot = -5, out, color = "#fff" }) => {
  const f = useCurrentFrame(); const k = ease(f, at, at + 12); const o = out ? 1 - ease(f, out, out + 8) : 1;
  return <div style={{ position: "absolute", left: x, top: y, padding: "10px 24px 26px 6px", fontFamily: "Caveat", fontWeight: 600, fontSize: size, lineHeight: 1.1, color, transform: `rotate(${rot}deg)`, clipPath: `inset(0 ${100 - k * 100}% 0 0)`, opacity: o, WebkitTextStroke: "7px rgba(0,0,0,.72)", paintOrder: "stroke fill", textShadow: "0 4px 18px rgba(0,0,0,.75)", whiteSpace: "nowrap" }}>{t}</div>;
};
const Tag: React.FC<{ t: string; y: number; at: number; size?: number; color?: string }> = ({ t, y, at, size = 38, color = "#fff" }) => {
  const f = useCurrentFrame(); const k = ease(f, at, at + 10);
  return <div style={{ position: "absolute", left: M, right: M, top: y, textAlign: "center", fontFamily: "InterVar", fontWeight: 800, fontSize: size, letterSpacing: size * 0.14, textTransform: "uppercase", color, opacity: k, WebkitTextStroke: "5px rgba(0,0,0,.6)", paintOrder: "stroke fill", textShadow: "0 2px 16px rgba(0,0,0,.8)" }}>{t}</div>;
};
const Round: React.FC<{ t: string; y: number; at: number; size: number }> = ({ t, y, at, size }) => { const s = useSp(at, 170, 17);
  return <div style={{ position: "absolute", left: 0, right: 0, top: y, textAlign: "center", fontFamily: "Baloo", fontWeight: 800, fontSize: size, lineHeight: 1, color: "#fff", letterSpacing: -size * 0.02, opacity: Math.min(1, s * 1.6), transform: `translateY(${(1 - s) * 36}px)`, textShadow: "0 4px 22px rgba(0,0,0,.5)" }}>{t}</div>; };
const RISE = Easing.bezier(0.25, 0.9, 0.3, 1);

// ---- 1. Little Rad Kid ----
const KID_BOX: Box = { x: M + 30, y: 205, w: W - 60, h: 132 };
const KID = 62, KIDPAGE = 132;
// the kid, slowed, moved down 150 px: the name starts behind him and rises until it sits clear above his beanie
const Kid: React.FC = () => { const f = useCurrentFrame(); const k = ease(f, 6, 40, RISE);
  return <Clip s={{ from: 57, to: 84, rate: 27 / KID }} len={KID} shift={150} zoom={false}
    behind={<Held t="LITTLE RAD KID" box={{ ...KID_BOX, y: KID_BOX.y + (1 - k) * 380 }} opacity={ease(f, 4, 10)} />}
    front={<><Script t="first stop" x={650} y={330} at={34} rot={-6} /><Tag t="Kids' clothing" y={1560} at={30} /></>} />; };
// his shop page: the name holds its place; photos and text scroll over it; gone before the product page (source 168)
// his shop page: the name shows on top; when the 2nd row of photos arrives its top edge wipes the name away
// (the page goes OVER it, nothing shows through). Row 2's top edge: y 408 at f30, 288 at f32, 144 at f34.
const KidPage: React.FC = () => { const f = useCurrentFrame(); const edge = interpolate(f, [30, 32, 34], [408, 288, 144], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const show = Math.max(0, Math.min(KID_BOX.h, edge - KID_BOX.y));
  return <Clip s={{ from: 84, to: 216, rate: 1 }} len={KIDPAGE} dim={0.02} zoom={false}
    front={<>{show > 0 ? <div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: KID_BOX.y + show, overflow: "hidden" }}><Held t="LITTLE RAD KID" box={KID_BOX} /></div> : null}
      <Tag t="Kids' clothing · shop online" y={1560} at={0} /></>} />; };

// ---- 2. Stroll Café ----
const CUP = 84, MENU = 86;
// cup is x 392-837, lid top y 837. The word grows out from behind the cup on both sides, then lifts clear above the lid.
const StrollCup: React.FC = () => { const f = useCurrentFrame();
  const k = ease(f, 6, 30, RISE), up = ease(f, 34, 58, Easing.bezier(0.45, 0, 0.2, 1));
  const w = interpolate(k, [0, 1], [360, 880]), y = interpolate(up, [0, 1], [930, 590]);
  return <Photo n={20} len={CUP} matte ox={614} oy={1100} behind={<Held t="STROLL" box={{ x: 614 - w / 2, y, w, h: 205 }} opacity={ease(f, 4, 10)} />}
    front={<><Script t="coffee at" x={130} y={436} at={52} rot={-6} /><Tag t="Café & wine bar" y={1330} at={50} /></>} />; };
// second Stroll shot: one clean photo, and the name does not move across the cut
const StrollMenu: React.FC = () => <Photo n={330} len={MENU} front={<>
  <Held t="STROLL" box={{ x: 174, y: 590, w: 880, h: 205 }} />
  <Script t="coffee at" x={130} y={436} at={-30} rot={-6} />
  <Tag t="Café · Portsmouth, NH" y={830} at={4} /></>} />;

// ---- 3. Wear House ----
const WEAR_BOX: Box = { x: 100, y: 590, w: 880, h: 205 };
const CLOTHES = 74, WEARPAGE = 79;
// one still + one cutout (smooth): the name starts BEHIND the jacket, then pops out in front, full colour
// the name scrolls UP behind the white jacket until it clears the top of it, then comes DOWN in front to its spot
const Clothes: React.FC = () => { const f = useCurrentFrame(); const SW = 30;
  const up = ease(f, 4, SW, Easing.bezier(0.4, 0, 0.3, 1)), down = ease(f, SW, SW + 22, Easing.bezier(0.3, 0, 0.15, 1)); const out = f >= SW;
  const a: Box = { x: 420, y: 760 - up * 745, w: 560, h: 124 };   // behind the jacket (x 540-864, top y 180)
  const L = (p: number, q: number) => p + (q - p) * down;
  const box: Box = out ? { x: L(420, WEAR_BOX.x), y: L(15, WEAR_BOX.y), w: L(560, WEAR_BOX.w), h: L(124, WEAR_BOX.h) } : a;
  const name = <Held t="WEAR HOUSE" box={box} opacity={ease(f, 2, 8)} />;
  return <Photo n={230} len={CLOTHES} matte={!out} behind={out ? undefined : name}
    front={<>{out ? name : null}<Script t="then shop" x={130} y={436} at={SW + 20} rot={-6} /><Tag t="Consignment" y={1560} at={30} /></>} />; };
// their Instagram slides up over the name and covers it
const WearPage: React.FC = () => { const f = useCurrentFrame(); const up = ease(f, 0, 18, Easing.bezier(0.3, 0, 0.15, 1));
  return <AbsoluteFill style={{ background: "#000" }}>
    <Photo n={230} len={WEARPAGE} z0={1.045} z1={1.045} front={<><Held t="WEAR HOUSE" box={WEAR_BOX} /><Script t="then shop" x={130} y={436} at={-20} rot={-6} /></>} />
    <AbsoluteFill style={{ transform: `translateY(${(1 - up) * 1920}px)`, boxShadow: "0 -30px 60px rgba(0,0,0,.45)" }}>
      <OffthreadVideo src={staticFile("clips/shop.mp4")} muted startFrom={250} playbackRate={0.75} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </AbsoluteFill>
    <Tag t="Consignment · Portsmouth, NH" y={1560} at={0} />
  </AbsoluteFill>; };

// ---- 4-6. the bars: the big name flies onto the printed name in the photo (unchanged) ----
const BAR = 78;
const XF = 14;   // cross-dissolve from the Wear House page
const Garrison: React.FC = () => <Still n={492} len={BAR + XF} ox={980} oy={360} fadeIn={XF}>
  <Fly t="GARRISON" a={{ x: M, y: 640, w: W, h: 200 }} b={{ x: 896, y: 232, w: 340, h: 86 }} at={2 + XF} land={30 + XF} to="#2a2a2a" />
  <Fly t="CITY" a={{ x: M + 200, y: 860, w: W - 400, h: 200 }} b={{ x: 896, y: 336, w: 150, h: 86 }} at={6 + XF} land={33 + XF} to="#2a2a2a" />
  <Fly t="BEERWORKS" a={{ x: M, y: 1080, w: W, h: 200 }} b={{ x: 896, y: 440, w: 380, h: 86 }} at={10 + XF} land={36 + XF} to="#2a2a2a" />
  <Script color={YEL} t="beers at" y={520} at={0 + XF} out={30 + XF} size={124} rot={-4} />
  <Tag t="Dover, NH" y={1600} at={44 + XF} />
</Still>;
const EarthEagle: React.FC = () => <Still n={420} len={BAR} ox={354} oy={1312}>
  <Fly t="EARTH" a={{ x: M + 60, y: 330, w: W - 120, h: 260 }} b={{ x: 168, y: 1196, w: 350, h: 116, r: -10 }} at={2} land={30} to="#F3E4DA" />
  <Fly t="EAGLE" a={{ x: M + 60, y: 612, w: W - 120, h: 260 }} b={{ x: 199, y: 1318, w: 330, h: 116, r: -10 }} at={6} land={33} to="#F3E4DA" />
  <Script color={YEL} t="trivia night" y={214} at={0} out={30} size={124} rot={-4} />
  <Tag t="Somersworth, NH" y={1640} at={44} /><Tag t="Trivia Wednesdays" y={1706} at={50} size={54} color={YEL} />
</Still>;
const Moose: React.FC = () => <Still n={456} len={BAR} ox={515} oy={790}>
  <Fly t="THIRSTY" a={{ x: M, y: 980, w: W, h: 230 }} b={{ x: 445, y: 690, w: 138, h: 54, r: -4 }} at={2} land={30} to="#1c1c1c" />
  <Fly t="MOOSE" a={{ x: M + 60, y: 1232, w: W - 120, h: 230 }} b={{ x: 456, y: 824, w: 120, h: 60 }} at={6} land={33} to="#1c1c1c" />
  <Script color={YEL} t="or on Tuesdays" y={870} at={0} out={30} size={124} rot={-4} />
  <Tag t="Dover, NH" y={1600} at={44} /><Tag t="Trivia Tuesdays" y={1666} at={50} size={54} color={YEL} />
</Still>;

// ---- intro + end -----------------------------------------------------------------
const INTRO = 84, END = 120;
const Intro: React.FC = () => <Clip s={{ from: 510, to: 570, rate: 0.7 }} len={INTRO} dim={0.26} front={<>
  <Tag t="Shop small" y={300} at={0} size={32} />
  <Round t="Support" y={372} at={4} size={176} /><Round t="Small Business" y={552} at={9} size={138} /><Round t="Month" y={706} at={14} size={176} />
  <Tag t="6 Seacoast spots to love this month" y={1330} at={26} size={30} /></>} />;
const LIST: [string, string][] = [["Little Rad Kid", "Online"], ["Stroll Café", "Portsmouth"], ["Wear House", "Portsmouth"], ["Garrison City Beerworks", "Dover"], ["Earth Eagle", "Somersworth"], ["Thirsty Moose", "Dover"]];
const End: React.FC = () => { const f = useCurrentFrame();
  return <Clip s={{ from: 510, to: 570, rate: 0.5 }} len={END + 6} dim={0.45} front={<>
    <Tag t="Shop small" y={240} at={0} size={32} />
    <Round t="Support small." y={296} at={2} size={128} />
    <div style={{ position: "absolute", left: M, right: M, top: 520, fontFamily: "InterVar", color: "#fff", textShadow: "0 2px 14px rgba(0,0,0,.6)" }}>
      {LIST.map(([n, town], i) => { const k = ease(f, 10 + i * 4, 20 + i * 4); return <div key={n} style={{ display: "flex", alignItems: "baseline", gap: 22, padding: "16px 0", borderBottom: i < LIST.length - 1 ? "2px solid rgba(255,255,255,.22)" : "none", opacity: k, transform: `translateX(${(1 - k) * -30}px)` }}>
        <span style={{ fontFamily: "Baloo", fontWeight: 800, fontSize: 46, width: 46, color: YEL }}>{i + 1}</span>
        <span style={{ fontSize: 46, fontWeight: 800, letterSpacing: -0.8, flex: 1 }}>{n}</span>
        <span style={{ fontSize: 34, fontWeight: 600, opacity: 0.85 }}>{town}</span>
      </div>; })}
    </div>
    <Tag t="Trivia · Moose Tue · Earth Eagle Wed" y={1260} at={40} size={36} color={YEL} />
    <Script t="share it & shop small this month" x={M} y={1400} at={48} size={62} rot={-3} />
  </>} />; };

const PARTS: [React.FC, number, number?][] = [[Intro, INTRO], [Kid, KID], [KidPage, KIDPAGE], [StrollCup, CUP], [StrollMenu, MENU], [Clothes, CLOTHES], [WearPage, WEARPAGE], [Garrison, BAR, XF], [EarthEagle, BAR], [Moose, BAR], [End, END]];
export const SHOP_DURATION = PARTS.reduce((a, p) => a + p[1], 0);
export const ShopSmall: React.FC = () => { let at = 0;
  return <AbsoluteFill style={{ background: "#000" }}>
    <style>{fonts}</style>
    {PARTS.map(([P, len, over = 0], i) => { const from = at - over; at += len; return <Sequence key={i} from={from} durationInFrames={len + over} layout="none"><P /></Sequence>; })}
  </AbsoluteFill>; };
