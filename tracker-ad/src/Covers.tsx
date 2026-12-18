import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { Phone, Clip } from "./Insta";
import { fontFace as adFonts } from "./Ad";

// Reel front covers, 1080 x 1920. One caption, nothing else on them.
// Instagram shows the middle 1080 x 1440 on the profile grid, so the caption
// and the point of the picture sit between y 240 and y 1680.
//   CoverApp  the app in the reel's phone on the cobalt field
//   CoverGym  a gym photo with the app on the phone (public/clips/cover-gym.jpg, built by scripts/cover-gym.py)
//   CoverMe   her own gym photo (public/clips/cover-me.jpg), same caption
const ACC = "#F6CE45", FIELD = "#3347F0", PAD = 70;
const LINES: [string, boolean][] = [["Group rates", false], ["with a personal", true], ["training", true], ["experience.", false]];
const Caption: React.FC<{ top: number; size?: number }> = ({ top, size = 124 }) =>
  <div style={{ position: "absolute", left: PAD, right: PAD, top, fontFamily: "InterTight", fontWeight: 800, fontSize: size, lineHeight: 1.0, letterSpacing: -size * 0.035, color: "#fff" }}>
    {LINES.map(([t, k], i) => <div key={i} style={{ color: k ? ACC : "#fff", whiteSpace: "nowrap" }}>{t}</div>)}
  </div>;

export const CoverApp: React.FC = () => <AbsoluteFill style={{ background: FIELD, perspective: 2600, perspectiveOrigin: "50% 45%" }}>
  <style>{adFonts}</style>
  <div style={{ position: "absolute", left: 1080 / 2 - 520 + 170, top: 800, width: 1040, height: 1040, borderRadius: "50%", background: ACC }} />
  <div style={{ position: "absolute", left: (1080 - 760) / 2, top: 830, transform: "rotateY(-8deg) rotateX(3deg)", transformOrigin: "50% 30%" }}>
    <Phone w={760} edge={8} style={{ left: 0, top: 0 }}><Clip start={360} /></Phone>
  </div>
  <Caption top={290} />
</AbsoluteFill>;

const PhotoCover: React.FC<{ file: string; pos?: string }> = ({ file, pos = "50% 50%" }) => <AbsoluteFill style={{ background: "#000" }}>
  <style>{adFonts}</style>
  <Img src={staticFile(file)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: pos }} />
  <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(24,34,150,.86) 0%, rgba(24,34,150,.74) 34%, rgba(24,34,150,.28) 47%, rgba(24,34,150,0) 58%)" }} />
  <Caption top={290} />
</AbsoluteFill>;
export const CoverGym: React.FC = () => <PhotoCover file="clips/cover-gym.jpg" />;
export const CoverMe: React.FC = () => <PhotoCover file="clips/cover-me.jpg" />;
