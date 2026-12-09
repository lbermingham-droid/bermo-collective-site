import React from "react";
import { AbsoluteFill, Img, Loop, OffthreadVideo, Sequence, interpolate, random, staticFile, useCurrentFrame, Easing } from "remotion";

// "12 Days of Small Business": one video per day, all from the same calendar picture, so the
// twelve match. All 12 doors -> the camera moves to that day's door -> the door swings open ->
// the business video is already playing on the back wall -> the camera goes through the opening
// until the video fills the frame. No light burst. Any door can open (the AI clip only opened door 6).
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
];   // frames = length of advent-dayN.mp4 at 30 fps (it loops)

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
const PUSH0 = 58, PUSH1 = 118;        // camera moves from the whole calendar to the door
const OPEN = 104, SWING = 34;         // door starts to swing; the business video starts here
const THRU0 = 124, DONE = 178;        // camera goes through the opening; at DONE the video fills the frame
const SETTLE = 26;                    // the video eases back to its full picture
const WALL = 0.84;                    // back wall size relative to the opening
const NEAR = 1.75;                    // zoom when the camera has reached the door
export const adventDayDuration = (day: number, hold = 5) => DONE + Math.round(hold * AD_FPS);

const Biz: React.FC<{ day: number; style?: React.CSSProperties }> = ({ day, style }) => { const d = AD_DAYS[day - 1];
  return <Sequence from={OPEN} layout="none"><Loop durationInFrames={d.frames}>
    <OffthreadVideo src={staticFile(`clips/advent-day${day}.mp4`)} muted style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...style }} />
  </Loop></Sequence>; };

export const AdventDay: React.FC<{ day: number; hold?: number }> = ({ day }) => {
  const f = useCurrentFrame(); const d = AD_DAYS[day - 1]; const r = doorRect(day);
  const wall = { w: r.w * WALL, h: r.h * WALL, x: r.x + r.w * (1 - WALL) / 2, y: r.y + r.h * (1 - WALL) / 2 };
  const END = 1080 / (wall.w * KS);                                   // zoom at which the back wall is as wide as the frame
  const COVER = (wall.h * KS * END) / 1920;                           // how much larger than the frame the video is at that moment
  // camera: zoom in log space so the speed feels even; the focus slides from the middle of the frame to the door
  const p1 = ease(f, PUSH0, PUSH1, Easing.bezier(0.45, 0, 0.25, 1)), p2 = ease(f, THRU0, DONE, Easing.bezier(0.55, 0, 0.35, 1));
  const drift = interpolate(f, [0, PUSH0 + 20], [0, Math.log(1.035)], { extrapolateRight: "clamp" });
  const S = Math.exp(drift + (Math.log(NEAR) - Math.log(1.035)) * p1 + (Math.log(END) - Math.log(NEAR)) * p2);
  const dcx = (r.x + r.w / 2) * KS - XO, dcy = (r.y + r.h / 2) * KS; const fx = 540 + (dcx - 540) * p1, fy = 960 + (dcy - 960) * p1;
  const swing = ease(f, OPEN, OPEN + SWING, Easing.bezier(0.35, 0, 0.2, 1)); const ang = -118 * swing;
  const title = ease(f, 6, 20) * (1 - ease(f, 50, 64));
  const card = ease(f, DONE + 6, DONE + 22, Easing.bezier(0.2, 0.8, 0.2, 1)) * (1 - ease(f, DONE + 84, DONE + 98));
  const settle = 1 + (COVER - 1) * (1 - ease(f, DONE, DONE + SETTLE, Easing.bezier(0.2, 0.7, 0.2, 1)));
  const tw = (i: number) => { const t = (f + random(`p${i}`) * 40) % 40; return Math.sin((t / 40) * Math.PI); };   // twinkle 0..1..0

  return <AbsoluteFill style={{ background: "#000", fontFamily: "InterVar" }}>
    <style>{fonts}</style>
    {f < DONE ? <AbsoluteFill style={{ transformOrigin: `${fx}px ${fy}px`, transform: `translate(${540 - fx}px, ${960 - fy}px) scale(${S})` }}>
      {/* everything in here is laid out in the picture's own pixels */}
      <div style={{ position: "absolute", left: -XO, top: 0, width: IW, height: IH, transformOrigin: "0 0", transform: `scale(${KS})` }}>
        <Img src={staticFile("clips/advent-calendar.jpg")} style={{ position: "absolute", inset: 0, width: IW, height: IH }} />
        {/* candle: a slow breath of warm light so the still picture is alive */}
        <div style={{ position: "absolute", left: -60, top: 640, width: 300, height: 300, borderRadius: "50%", background: "radial-gradient(circle, rgba(255,190,90,.22), transparent 62%)", opacity: 0.55 + 0.45 * Math.sin(f / 7) * Math.sin(f / 3.1) }} />
        {/* a few gold glints near the day's door before it opens */}
        {f < OPEN + 20 ? Array.from({ length: 9 }, (_, i) => { const a = random(`a${day}-${i}`) * Math.PI * 2, rad = 0.55 + random(`r${i}`) * 0.2; const o = tw(i) * ease(f, 30, 60) * (1 - ease(f, OPEN, OPEN + 20)); const sz = 2.2 + random(`s${i}`) * 2.2;
          return <div key={i} style={{ position: "absolute", left: r.x + r.w / 2 + Math.cos(a) * r.w * rad - sz / 2, top: r.y + r.h / 2 + Math.sin(a) * r.h * rad - sz / 2, width: sz, height: sz, borderRadius: "50%", background: "#FFE9A8", boxShadow: "0 0 5px 1px rgba(255,214,120,.9)", opacity: o }} />; }) : null}

        {f >= OPEN ? <div style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h }}>
          {/* the compartment: four inner walls and the back wall, seen head-on */}
          <div style={{ position: "absolute", inset: 0, background: "#3a2814" }} />
          {([["0 0, 100% 0, 92% 8%, 8% 8%", "linear-gradient(180deg, #6b4a22, #3d2a12)"], ["100% 0, 100% 100%, 92% 92%, 92% 8%", "linear-gradient(270deg, #a67a3d, #6a4a22)"], ["0 100%, 100% 100%, 92% 92%, 8% 92%", "linear-gradient(0deg, #b98a47, #7a5628)"], ["0 0, 8% 8%, 8% 92%, 0 100%", "linear-gradient(90deg, #7d5829, #4a3317)"]] as [string, string][])
            .map(([pts, col], i) => <div key={i} style={{ position: "absolute", inset: 0, background: col, clipPath: `polygon(${pts})` }} />)}
          <div style={{ position: "absolute", left: wall.x - r.x, top: wall.y - r.y, width: wall.w, height: wall.h, overflow: "hidden", background: "#201509" }}>
            <Biz day={day} />
            {/* the door's shadow leaves the wall as it swings clear; a slight warm tint at first, no light */}
            <AbsoluteFill style={{ background: "linear-gradient(90deg, rgba(20,10,0,.85), rgba(20,10,0,.35))", opacity: 1 - ease(f, OPEN, OPEN + SWING + 6, Easing.linear) }} />
            <AbsoluteFill style={{ background: "#ffcf80", mixBlendMode: "soft-light", opacity: 0.35 * (1 - ease(f, OPEN + 10, OPEN + 50, Easing.linear)) }} />
          </div>
          <div style={{ position: "absolute", inset: 0, boxShadow: "inset 0 0 7px 1px rgba(20,10,0,.55)" }} />
          {/* the door: its own pixels on the front, card on the back, hinged on the left */}
          <div style={{ position: "absolute", inset: 0, perspective: 620, perspectiveOrigin: "50% 50%" }}>
            <div style={{ position: "absolute", inset: 0, transformOrigin: "0 50%", transform: `rotateY(${ang}deg)`, transformStyle: "preserve-3d" }}>
              <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", backgroundImage: `url(${staticFile("clips/advent-calendar.jpg")})`, backgroundSize: `${IW}px ${IH}px`, backgroundPosition: `${-r.x}px ${-r.y}px` }}>
                <AbsoluteFill style={{ background: "#000", opacity: 0.45 * Math.min(1, swing * 2.2) }} />
              </div>
              <div style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", transform: "rotateY(180deg)", background: "linear-gradient(90deg, #cdbd98, #efe4c8 60%, #e2d5b4)" }}>
                <AbsoluteFill style={{ background: "#2a1a05", opacity: 0.38 * (1 - ease(swing, 0.5, 1, Easing.linear)) }} />
              </div>
            </div>
          </div>
        </div> : null}
      </div>
    </AbsoluteFill> : <AbsoluteFill style={{ overflow: "hidden" }}><Biz day={day} style={{ transform: `scale(${settle})` }} /></AbsoluteFill>}

    {/* series title, top, inside 70 px margins */}
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.6) 0%, transparent 32%)", opacity: title }} />
    <div style={{ position: "absolute", left: 70, right: 70, top: 170, textAlign: "center", color: IVORY, opacity: title, transform: `translateY(${(1 - title) * 20}px)`, textShadow: "0 4px 26px rgba(0,0,0,.85)" }}>
      <div style={{ fontFamily: "Caveat", fontWeight: 600, fontSize: 70, color: GOLD, transform: "rotate(-3deg)" }}>Seacoast NH</div>
      <div style={{ fontFamily: "DMSerif", fontSize: 112, lineHeight: 0.98 }}>12 Days of<br />Small Business</div>
    </div>

    {/* the day's name on its own solid card, so it never sits on the footage's own text; it leaves after about 3 s */}
    <div style={{ position: "absolute", left: 70, right: 70, bottom: 360, opacity: Math.min(1, card * 1.6), transform: `translateY(${(1 - card) * 60}px)`, background: GREEN, borderRadius: 26, padding: "40px 46px 44px", color: IVORY }}>
      <div style={{ fontWeight: 800, fontSize: 30, letterSpacing: 5, color: GOLD }}>DAY {day} OF 12</div>
      <div style={{ fontFamily: "DMSerif", fontSize: d.name.length > 16 ? 78 : 104, lineHeight: 1.02, marginTop: 12 }}>{d.name}</div>
      <div style={{ fontWeight: 700, fontSize: 32, letterSpacing: 4, marginTop: 14, textTransform: "uppercase", opacity: 0.86 }}>{d.tag}</div>
    </div>
  </AbsoluteFill>;
};
