import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { Phone, Clip } from "./Insta";
import { fontFace as adFonts } from "./Ad";

// Reel front covers, 1080 x 1920, full bleed. The logo and one caption, nothing else.
// Instagram shows the middle 1080 x 1440 on the profile grid (y 240 to 1680), so the
// logo and caption keep 120 px clear inside THAT area: nothing above y 360 or below
// y 1560, nothing left of x 120 or right of x 960.
// White logo (her file, no background) top left, the way Ladder places theirs.
// Never put the logo on yellow.
//   CoverApp    the app in the reel's phone on the cobalt field
//   CoverClass  a lifter and her coach in a small class (public/clips/cover-class.jpg)
//   CoverGym    stock gym photo, the app on the coach's phone (public/clips/cover-gym.jpg, scripts/cover-gym.py)
const ACC = "#F6CE45", FIELD = "#3347F0", PAD = 120, TOP = 360, SIZE = 116;
const LINES: [string, boolean][] = [["Group rates", false], ["with a personal", true], ["training", true], ["experience.", false]];
const Logo: React.FC = () => <Img src={staticFile("site/bermo-logo-white.png")} style={{ position: "absolute", left: PAD, top: TOP, width: 280 }} />;
// `bottom` pins the caption's last line to that y; otherwise it starts at `top`.
const Caption: React.FC<{ top?: number; bottom?: number }> = ({ top, bottom }) =>
  <div style={{ position: "absolute", left: PAD, right: PAD, top: bottom != null ? bottom - SIZE * LINES.length : top, fontFamily: "InterTight", fontWeight: 800, fontSize: SIZE, lineHeight: 1.0, letterSpacing: -4, color: "#fff", textShadow: "0 2px 30px rgba(8,12,60,.35)" }}>
    <style>{adFonts}</style>
    {LINES.map(([t, k], i) => <div key={i} style={{ color: k ? ACC : "#fff", whiteSpace: "nowrap" }}>{t}</div>)}
  </div>;

export const CoverApp: React.FC = () => <AbsoluteFill style={{ background: FIELD, perspective: 2600, perspectiveOrigin: "50% 45%" }}>
  <div style={{ position: "absolute", left: 250, top: 1130, width: 1000, height: 1000, borderRadius: "50%", background: ACC }} />
  <div style={{ position: "absolute", left: (1080 - 720) / 2, top: 1030, transform: "rotateY(-8deg) rotateX(3deg)", transformOrigin: "50% 30%" }}>
    <Phone w={720} edge={8} style={{ left: 0, top: 0 }}><Clip start={360} /></Phone>
  </div>
  <Logo /><Caption top={TOP + 138} />
</AbsoluteFill>;

export const CoverClass: React.FC = () => <AbsoluteFill style={{ background: "#000" }}>
  <Img src={staticFile("clips/cover-class.jpg")} style={{ position: "absolute", inset: 0, width: 1080, height: 1920 }} />
  <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(40,56,226,.94) 0px, rgba(40,56,226,.9) 760px, rgba(40,56,226,.5) 960px, rgba(40,56,226,0) 1130px)" }} />
  <Logo /><Caption top={TOP + 138} />
</AbsoluteFill>;

export const CoverGym: React.FC = () => <AbsoluteFill style={{ background: "#000" }}>
  <Img src={staticFile("clips/cover-gym.jpg")} style={{ position: "absolute", inset: 0, width: 1080, height: 1920 }} />
  <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(16,22,110,.78) 0px, rgba(16,22,110,.62) 700px, rgba(16,22,110,.18) 980px, rgba(16,22,110,0) 1120px)" }} />
  <Logo /><Caption top={TOP + 138} />
</AbsoluteFill>;

// ---- gym-poster direction: real photo, no colour wash, tall heavy capitals ----
const CAPS: [string, boolean][] = [["GROUP RATES", false], ["WITH A PERSONAL", true], ["TRAINING", true], ["EXPERIENCE.", false]];
const Caps: React.FC<{ top: number }> = ({ top }) =>
  <div style={{ position: "absolute", left: PAD, right: PAD, top, fontFamily: "Anton", fontSize: 124, lineHeight: 1.0, letterSpacing: 0.5, color: "#fff", textTransform: "uppercase" }}>
    <style>{adFonts}</style>
    {CAPS.map(([t, k], i) => <div key={i} style={{ color: k ? ACC : "#fff", whiteSpace: "nowrap" }}>{t}</div>)}
  </div>;
export const CoverGymB: React.FC = () => <AbsoluteFill style={{ background: "#000" }}>
  <Img src={staticFile("clips/cover-gym.jpg")} style={{ position: "absolute", inset: 0, width: 1080, height: 1920 }} />
  <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.88) 0px, rgba(0,0,0,.74) 720px, rgba(0,0,0,.2) 1000px, rgba(0,0,0,0) 1120px, rgba(0,0,0,0) 1650px, rgba(0,0,0,.55) 1920px)" }} />
  <Logo /><Caps top={TOP + 132} />
</AbsoluteFill>;
