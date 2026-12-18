import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { Phone, Clip } from "./Insta";
import { fontFace as adFonts } from "./Ad";

// Reel front covers, 1080 x 1920. The logo and one caption, nothing else.
// Instagram shows the middle 1080 x 1440 on the profile grid (y 240 to 1680),
// so the logo and caption keep 120 px clear inside THAT area on every side:
// nothing above y 360, nothing left of x 120 or right of x 960.
// Logo top left, the way Ladder places theirs. The logo is her file in blue with
// no background, so it always sits on white: never on yellow, never on a photo.
//   CoverApp    the app in the reel's phone
//   CoverGym    stock gym photo, the app on the coach's phone (public/clips/cover-gym.jpg, scripts/cover-gym.py)
//   CoverClass  a lifter and her coach in a small class (public/clips/cover-class.jpg)
const BLUE = "#4257F2", INK = "#0B0D1F", ACC = "#F6CE45", PAD = 120, TOP = 360;
const LINES: [string, boolean][] = [["Group rates", false], ["with a personal", true], ["training", true], ["experience.", false]];
const Head: React.FC = () => <>
  <style>{adFonts}</style>
  <Img src={staticFile("site/bermo-logo-blue.png")} style={{ position: "absolute", left: PAD, top: TOP, width: 280 }} />
  <div style={{ position: "absolute", left: PAD, right: PAD, top: TOP + 138, fontFamily: "InterTight", fontWeight: 800, fontSize: 116, lineHeight: 1.0, letterSpacing: -4, color: INK }}>
    {LINES.map(([t, k], i) => <div key={i} style={{ color: k ? BLUE : INK, whiteSpace: "nowrap" }}>{t}</div>)}
  </div>
</>;

export const CoverApp: React.FC = () => <AbsoluteFill style={{ background: "#fff", perspective: 2600, perspectiveOrigin: "50% 45%" }}>
  <div style={{ position: "absolute", left: 250, top: 1130, width: 1000, height: 1000, borderRadius: "50%", background: ACC }} />
  <div style={{ position: "absolute", left: (1080 - 720) / 2, top: 1030, transform: "rotateY(-8deg) rotateX(3deg)", transformOrigin: "50% 30%" }}>
    <Phone w={720} edge={8} style={{ left: 0, top: 0 }}><Clip start={360} /></Phone>
  </div>
  <Head />
</AbsoluteFill>;

export const CoverGym: React.FC = () => <AbsoluteFill style={{ background: "#fff" }}>
  <Img src={staticFile("clips/cover-gym.jpg")} style={{ position: "absolute", left: 0, top: 1000, width: 1080, height: 920 }} />
  <Head />
</AbsoluteFill>;

export const CoverClass: React.FC = () => <AbsoluteFill style={{ background: "#fff" }}>
  <Img src={staticFile("clips/cover-class.jpg")} style={{ position: "absolute", inset: 0, width: 1080, height: 1920 }} />
  <AbsoluteFill style={{ background: "linear-gradient(180deg, #fff 0px, #fff 900px, rgba(255,255,255,0) 1090px)" }} />
  <Head />
</AbsoluteFill>;
