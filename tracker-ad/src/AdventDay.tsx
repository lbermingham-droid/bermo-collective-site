import React from "react";
import { AbsoluteFill, Freeze, Img, OffthreadVideo, Sequence, interpolate, random, staticFile, useCurrentFrame, Easing } from "remotion";

// "12 Days of Small Business": one video per day, all from the same calendar picture, so the
// twelve match. All 12 doors -> the camera moves to that day's door -> the door swings open ->
// the business video is already playing on the back wall -> the camera goes through the opening
// until the video fills the frame. No light burst. Any door can open (the AI clip only opened door 6).
// The camera is ONE continuous move, like her reference video: it never stops between the wide shot and
// the inside of the door. (A first build moved, stopped, lurched and stopped again; that read as a glitch.)
//
// Inputs (gitignored, see advent/HANDOFF.md):
//   public/clips/advent-calendar.jpg   copy of advent/calendar.jpg
//   public/clips/advent-dayN.mp4       that day's business video, 9:16
//
//   npx remotion render src/index.ts AdventDay out/advent-day3.mp4 --props='{"day":3}'
export const AD_FPS = 30;
export const AD_DAYS: { name: string; tag: string; frames: number }[] = [
  { name: "Little Rad Kid", tag: "Kids' clothing", frames: 159 },
  { name: "Stroll Café", tag: "Portsmouth, NH", frames: 93 },
  { name: "Wear House", tag: "Portsmouth, NH", frames: 93 },
  { name: "Garrison City Beerworks", tag: "Dover, NH", frames: 36 },
  { name: "Earth Eagle", tag: "Somersworth, NH", frames: 36 },
  { name: "Thirsty Moose", tag: "Dover, NH", frames: 36 },
];   // frames = length of advent-dayN.mp4 at 30 fps. It plays once and then holds its last frame (a loop jumps).

const IVORY = "#F6EBD6", GOLD = "#E3B34B", GREEN = "#1B3A2D";
const fonts = `@font-face{font-family:DMSerif;src:url(${staticFile("fonts/dmserif.woff2")}) format("woff2")}
@font-face{font-family:Caveat;font-weight:600;src:url(${staticFile("fonts/caveat-600.woff2")}) format("woff2")}
@font-face{font-family:InterVar;font-weight:100 900;src:url(${staticFile("fonts/inter-var.woff2")}) format("woff2")}`;
const ease = (f: number, a: number, b: number, e = Easing.bezier(0.3, 0, 0.2, 1)) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });

// door rectangles in the picture's own pixels (768 x 1344); same numbers as advent/index.html
const COLS = [[230.7, 319.3], [325, 413.3], [419.3, 504], [509.3, 591.7]];
const ROWS = [[400.7, 580.7, 4.3, 0], [588.3, 763.3, 0, -3], [771.7, 952.7, -5, -11]];
const IW = 768, IH = 1344, KS = 1920 / IH, XO = (IW * KS - 1080) / 2;      // picture shown "cover" in 1080 x 1920
const doorRect = (day: number) => { const i = day - 1, c = i % 4, r = Math.floor(i / 4), [x0, x1] = COLS[c], [y0, y1, dt, db] = ROWS[r];
  const top = y0 + dt * c / 3, bottom = y1 + db * c / 3; return { x: x0, y: top, w: x1 - x0, h: bottom - top }; };

// timeline
const DONE = 204;                     // the camera is inside: the video fills the frame exactly
const OPEN = 86, SWING = 44;          // the door swings while the camera is still travelling; the video starts at OPEN
const OUT = 84, TAIL = 50;            // ending: one continuous pull back to the whole calendar, then the title holds
const WALL = 0.84;                    // back wall width relative to the opening (the wall itself is 9:16, like the video)
const holdF = (hold = 4) => Math.round(hold * AD_FPS);
export const adventDayDuration = (day: number, hold = 4) => DONE + holdF(hold) + OUT + TAIL;

// camera progress 0..1 for the move in: speed rises gently, keeps building, then glides to a stop. Never pauses.
const N = 400, TABLE = (() => { const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const v = (u: number) => sm(0, 0.14, u) * (0.55 + 0.9 * u) * (1 - sm(0.8, 1, u)); const out = [0]; for(let i = 1; i <= N; i++) out.push(out[i - 1] + v((i - 0.5) / N)); return out.map(x => x / out[N]); })();
const travel = (t: number) => { const x = Math.min(1, Math.max(0, t)) * N, i = Math.min(N - 1, Math.floor(x)); return TABLE[i] + (TABLE[i + 1] - TABLE[i]) * (x - i); };

// the business video: plays once from the moment the door opens, then holds its last frame
const Biz: React.FC<{ day: number; style?: React.CSSProperties }> = ({ day, style }) => { const f = useCurrentFrame(); const d = AD_DAYS[day - 1];
  return <Freeze frame={Math.min(f, OPEN + d.frames - 2)}><Sequence from={OPEN} layout="none">
    <OffthreadVideo src={staticFile(`clips/advent-day${day}.mp4`)} muted style={{ position: "absolute", ...style }} />
  </Sequence></Freeze>; };

export const AdventDay: React.FC<{ day: number; hold?: number }> = ({ day, hold }) => {
  const f = useCurrentFrame(); const d = AD_DAYS[day - 1]; const r = doorRect(day);
  const OUT0 = DONE + holdF(hold), OUT1 = OUT0 + OUT;
  const END = 1080 / (r.w * WALL * KS);                               // zoom at which the back wall is exactly as wide as the frame
  // one number drives the whole camera: 0 = whole calendar, 1 = inside the door
  const e = f < OUT0 ? travel((f - 8) / (DONE - 8)) : travel(1 - (f - OUT0) / OUT);
  const S = Math.exp(Math.log(END) * e);
  const q = (1 - 1 / S) / (1 - 1 / END);                              // the door drifts to the middle of the frame as the camera closes in
  const dcx = (r.x + r.w / 2) * KS - XO, dcy = (r.y + r.h / 2) * KS; const fx = 540 + (dcx - 540) * q, fy = 960 + (dcy - 960) * q;
  const cam: React.CSSProperties = { transformOrigin: `${fx}px ${fy}px`, transform: `translate(${540 - fx}px, ${960 - fy}px) scale(${S})` };
  const pic: React.CSSProperties = { position: "absolute", left: -XO, top: 0, width: IW, height: IH, transformOrigin: "0 0", transform: `scale(${KS})` };   // children are in the picture's own pixels
  // The compartment is ONE element for the whole video, in frame pixels: the opening with its inner walls, and a
  // 1080 x 1920 back wall in the middle holding the video. Scale k = 1 means the wall is the frame.
  const BW = 1080 / WALL, BH = BW * r.h / r.w, ix = (BW - 1080) / 2, iy = (BH - 1920) / 2;
  const k = S / END, wx = (dcx - fx) * S + 540, wy = (dcy - fy) * S + 960;
  const px = (x: number, y: number) => `${(x / BW) * 100}% ${(y / BH) * 100}%`;
  const A = px(ix, iy), B = px(ix + 1080, iy), C = px(ix + 1080, iy + 1920), D = px(ix, iy + 1920);
  const WALLS: [string, string][] = [[`0 0, 100% 0, ${B}, ${A}`, "linear-gradient(180deg, #6b4a22, #2f200d)"], [`100% 0, 100% 100%, ${C}, ${B}`, "linear-gradient(270deg, #a67a3d, #5a3f1c)"],
    [`0 100%, 100% 100%, ${C}, ${D}`, "linear-gradient(0deg, #b98a47, #5f431e)"], [`0 0, ${A}, ${D}, 0 100%`, "linear-gradient(90deg, #7d5829, #3e2b12)"]];
  const g = 1 + 0.05 * ease(f, DONE - 20, OUT0, Easing.bezier(0.3, 0, 0.7, 1));        // the footage keeps drifting in a little; never reverses
  const swing = ease(f, OPEN, OPEN + SWING, Easing.bezier(0.4, 0, 0.2, 1)); const ang = -118 * swing;
  const isOpen = f >= OPEN; const near = ease(e, 0.72, 1, Easing.linear);              // 0..1 over the last stretch through the door
  const glow = swing * (1 - near) * (f < OUT0 ? 1 : 0.5);                              // warm light spilling from the open door
  const bloom = Math.sin(Math.PI * ease(e, 0.6, 1, Easing.linear)) * (f < OUT0 ? 1 : 0.6) + (f >= DONE && f < DONE + 24 ? 0 : 0);   // a soft gold veil as the camera passes the doorway
  const title = ease(f, 6, 20) * (1 - ease(f, 58, 74)) + ease(f, OUT1 - 16, OUT1 + 6);
  const inside = f >= DONE && f < OUT0;
  const card = ease(f, DONE + 8, DONE + 24, Easing.bezier(0.2, 0.8, 0.2, 1)) * (1 - ease(f, Math.min(DONE + 86, OUT0 - 22), Math.min(DONE + 100, OUT0 - 6)));

  return <AbsoluteFill style={{ background: "#000", fontFamily: "InterVar" }}>
    <style>{fonts}</style>
    {/* 1. the calendar picture */}
    {k < 0.999 ? <AbsoluteFill style={cam}><div style={pic}>
      <Img src={staticFile("clips/advent-calendar.jpg")} style={{ position: "absolute", inset: 0, width: IW, height: IH }} />
    </div></AbsoluteFill> : null}

    {/* 2. the compartment: inner walls and the back wall with the business video */}
    {isOpen ? <div style={{ position: "absolute", left: 0, top: 0, width: BW, height: BH, transformOrigin: "0 0", transform: `translate(${wx - BW / 2 * k}px, ${wy - BH / 2 * k}px) scale(${k})`, background: "#2a1c0b", overflow: "hidden" }}>
      {WALLS.map(([pts, col], i) => <div key={i} style={{ position: "absolute", inset: 0, background: col, clipPath: `polygon(${pts})` }} />)}
      <div style={{ position: "absolute", left: ix, top: iy, width: 1080, height: 1920, overflow: "hidden", background: "#201509" }}>
        <Biz day={day} style={{ inset: 0, width: 1080, height: 1920, objectFit: "cover", transform: `scale(${g})` }} />
        {/* the door's shadow leaves the wall as it swings clear */}
        <AbsoluteFill style={{ background: "linear-gradient(90deg, rgba(20,10,0,.8), rgba(20,10,0,.3))", opacity: 1 - ease(f, OPEN, OPEN + SWING + 8, Easing.linear) }} />
      </div>
    </div> : null}

    {/* 3. the door, over the compartment */}
    {isOpen && k < 0.999 ? <AbsoluteFill style={cam}><div style={pic}><div style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h }}>
      {/* one flat sheet on a left hinge. Its own pixels until it is edge-on, card after. (An <Img>, so the frame waits for it.) */}
      <div style={{ position: "absolute", inset: 0, transformOrigin: "0 50%", transform: `perspective(620px) rotateY(${ang}deg)`, overflow: "hidden", background: "linear-gradient(270deg, #cdbd98, #efe4c8 60%, #e2d5b4)" }}>
        <Img src={staticFile("clips/advent-calendar.jpg")} style={{ position: "absolute", left: -r.x, top: -r.y, width: IW, height: IH, maxWidth: "none", opacity: ang > -90 ? 1 : 0 }} />
        <AbsoluteFill style={{ background: ang > -90 ? "#000" : "#2a1a05", opacity: ang > -90 ? 0.5 * Math.min(1, swing * 2.4) : 0.4 * (1 - ease(swing, 0.55, 1, Easing.linear)) }} />
      </div>
    </div></div></AbsoluteFill> : null}

    {/* 4. the magic: warm light spilling from the doorway, gold dust drifting out of it, a soft veil on the way through. No burst. */}
    {isOpen && glow > 0.01 ? <div style={{ position: "absolute", left: wx - 1080 * k * 2.1, top: wy - 1080 * k * 2.1, width: 1080 * k * 4.2, height: 1080 * k * 4.2, borderRadius: "50%", mixBlendMode: "screen", opacity: glow * 0.75,
      background: "radial-gradient(circle, rgba(255,206,120,.55) 0%, rgba(255,186,90,.22) 34%, rgba(255,170,70,0) 68%)" }} /> : null}
    {isOpen ? Array.from({ length: 54 }, (_, i) => { const life = 50 + random(`l${i}`) * 50, born = OPEN + 4 + random(`b${i}`) * (DONE - OPEN - 30) + (f >= OUT0 ? OUT0 - OPEN : 0), age = f - born; if(age < 0 || age > life) return null;
      const a = random(`a${i}`) * Math.PI * 2, t = age / life, dist = (0.35 + 1.5 * t) * 1080 * k * (0.5 + random(`d${i}`) * 0.7), sz = (3 + random(`s${i}`) * 5) * Math.min(2.2, 0.6 + k * 3);
      const o = Math.sin(Math.PI * t) * (0.5 + 0.5 * Math.sin(age / 3 + i)) * (1 - near * 0.85);
      return <div key={i} style={{ position: "absolute", left: wx + Math.cos(a) * dist - sz / 2, top: wy + Math.sin(a) * dist * 1.25 - t * 40 - sz / 2, width: sz, height: sz, borderRadius: "50%", background: "#FFEDB8", boxShadow: `0 0 ${sz * 1.6}px ${sz * 0.5}px rgba(255,205,110,.75)`, opacity: o }} />; }) : null}
    <AbsoluteFill style={{ mixBlendMode: "screen", opacity: bloom * 0.6, background: "radial-gradient(ellipse at 50% 50%, rgba(255,200,110,.05) 0%, rgba(255,190,95,.38) 55%, rgba(255,176,78,.72) 100%)" }} />

    {/* series title, top, inside 70 px margins */}
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.6) 0%, transparent 32%)", opacity: title }} />
    <div style={{ position: "absolute", left: 70, right: 70, top: 170, textAlign: "center", color: IVORY, opacity: title, transform: `translateY(${(1 - Math.min(1, title)) * 20}px)`, textShadow: "0 4px 26px rgba(0,0,0,.85)" }}>
      <div style={{ fontFamily: "Caveat", fontWeight: 600, fontSize: 70, color: GOLD, transform: "rotate(-3deg)" }}>Seacoast NH</div>
      <div style={{ fontFamily: "DMSerif", fontSize: 112, lineHeight: 0.98 }}>12 Days of<br />Small Business</div>
    </div>

    {/* the day's name on its own solid card, so it never sits on the footage's own text; it leaves after about 3 s */}
    <div style={{ position: "absolute", left: 70, right: 70, bottom: 360, opacity: inside ? Math.min(1, card * 1.6) : 0, transform: `translateY(${(1 - card) * 60}px)`, background: GREEN, borderRadius: 26, padding: "40px 46px 44px", color: IVORY }}>
      <div style={{ fontWeight: 800, fontSize: 30, letterSpacing: 5, color: GOLD }}>DAY {day} OF 12</div>
      <div style={{ fontFamily: "DMSerif", fontSize: d.name.length > 16 ? 78 : 104, lineHeight: 1.02, marginTop: 12 }}>{d.name}</div>
      <div style={{ fontWeight: 700, fontSize: 32, letterSpacing: 4, marginTop: 14, textTransform: "uppercase", opacity: 0.86 }}>{d.tag}</div>
    </div>
  </AbsoluteFill>;
};
