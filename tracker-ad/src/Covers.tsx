import React from "react";
import { AbsoluteFill, Img, staticFile, delayRender, continueRender } from "remotion";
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

// The reel's phone, flat and alone on a transparent ground, for placing into photos (scripts/cover-gym.py).
export const PhoneFlat: React.FC = () => <AbsoluteFill>
  <Phone w={1100} style={{ left: 40, top: 40 }}><Clip start={360} /></Phone>
</AbsoluteFill>;

// Feed-size cover (1080 x 1350). The photo is left natural: people training, the coach
// holding the phone. Caption sits in white labels, the blue logo in its own label
// (blue does not read straight on a dark photo). Everything keeps 120 px from the edges.
const LABEL: React.CSSProperties = { background: "#fff", borderRadius: 18, padding: "10px 22px 12px", fontFamily: "InterTight", fontWeight: 800, fontSize: 62, lineHeight: 1, letterSpacing: -1.5, textTransform: "uppercase", whiteSpace: "nowrap", color: "#0b0b12" };
export const CoverPost: React.FC = () => <AbsoluteFill style={{ background: "#000" }}>
  <style>{adFonts}</style>
  <Img src={staticFile("clips/cover-gym.jpg")} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
  <div style={{ position: "absolute", left: PAD, top: PAD, background: "#fff", borderRadius: 18, padding: "16px 22px 14px" }}>
    <Img src={staticFile("site/bermo-logo-blue.png")} style={{ display: "block", width: 190 }} />
  </div>
  <div style={{ position: "absolute", left: PAD, bottom: PAD, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
    {LINES.map(([t, k], i) => <div key={i} style={{ ...LABEL, color: k ? FIELD : "#0b0b12" }}>{t}</div>)}
  </div>
</AbsoluteFill>;

// Reel covers on her gym photo (public/clips/cover-hand*.jpg, scripts/cover-hand.py), 1080 x 1920.
// Logo and caption stay inside the grid crop with 120 px clear (x 120-960, y 360-1560).
const wide = `@font-face{font-family:ArchivoWide;font-weight:900;src:url(${staticFile("fonts/archivo-wide-900.woff2")}) format("woff2")}`;
const Photo: React.FC<{ src: string }> = ({ src }) => <Img src={staticFile(src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />;
// Logo treatments: "blue" straight on the photo, "white", or "label" (blue on a white label).
export type LogoKind = "blue" | "white" | "label";
const BlueLogo: React.FC<{ kind?: LogoKind; w?: number }> = ({ kind = "blue", w = 250 }) => kind === "label"
  ? <div style={{ position: "absolute", left: PAD, top: TOP, background: "#fff", borderRadius: 16, padding: "16px 22px 14px" }}><Img src={staticFile("site/bermo-logo-blue.png")} style={{ display: "block", width: w - 44 }} /></div>
  : <Img src={staticFile(`site/bermo-logo-${kind}.png`)} style={{ position: "absolute", left: PAD, top: TOP, width: w }} />;
// White logo, bottom centre, 120 px up from the bottom edge of the frame.
const FootLogo: React.FC = () => <Img src={staticFile("site/bermo-logo-white.png")} style={{ position: "absolute", left: (1080 - 230) / 2, top: 1920 - PAD - 81, width: 230 }} />;
// The photo is scaled up a touch from the bottom so the phone sits higher and the caption can be huge.
const HandPhoto: React.FC<{ src: string }> = ({ src }) => <Img src={staticFile(src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: "scale(1.08)", transformOrigin: "40% 100%" }} />;
const BOOM = ["Group rates", "with a", "personal", "training", "experience."];
const Boom: React.FC<{ key2?: string }> = ({ key2 = "#fff" }) =>
  <div style={{ position: "absolute", left: PAD, right: PAD, top: 872, textAlign: "center", fontFamily: "Anton", fontSize: 168, lineHeight: "152px", color: "#fff", textTransform: "uppercase", whiteSpace: "nowrap" }}>
    <style>{adFonts}</style>
    {BOOM.map((t, i) => <div key={i} style={{ color: i === 2 || i === 3 ? key2 : "#fff" }}>{t}</div>)}
  </div>;
const SHADE = "linear-gradient(180deg, rgba(0,0,0,.15) 0%, rgba(0,0,0,0) 25%, rgba(0,0,0,0) 40%, rgba(0,0,0,.78) 56%, rgba(0,0,0,.88) 100%)";
// A: colour photo, "personal training" in yellow.
export const CoverHandA: React.FC = () => <AbsoluteFill style={{ background: "#000" }}>
  <HandPhoto src="clips/cover-hand.jpg" /><AbsoluteFill style={{ background: SHADE }} /><Boom key2={ACC} /><FootLogo />
</AbsoluteFill>;
// B: black and white photo, the app the only colour.
export const CoverHandB: React.FC = () => <AbsoluteFill style={{ background: "#000" }}>
  <HandPhoto src="clips/cover-hand-bw.jpg" /><AbsoluteFill style={{ background: SHADE }} /><Boom /><FootLogo />
</AbsoluteFill>;

// C: the chosen cover. "personal training" in ice mint; the photo's darker, cooler grade is
// done in scripts/cover-hand.py so the app screen keeps its colour.
// The headline is set at 100 px, measured, then scaled to fill the 840 x 450 box under the phone,
// so any font can be tried with --props='{"font":"barlowc"}'. In `lines`, text after | is mint.
const MINT = "#A4F4D4";
const L3 = ["Group rates with a", "|personal training", "experience."], L4 = ["Group rates", "with a |personal", "|training", "experience."];
export const COVER_FONTS: Record<string, { file: string; italic?: boolean; lines: string[]; lh: number; ls?: number }> = {
  anton: { file: "anton", lines: L3, lh: 0.98 },
  barlowc: { file: "barlowc", italic: true, lines: L3, lh: 0.9 },
  bigsh: { file: "bigsh", lines: L3, lh: 0.92 },
  bebas: { file: "bebas", lines: L3, lh: 0.9 },
  sairaxc: { file: "sairaxc", lines: L3, lh: 0.94 },
  kanit: { file: "kanit", italic: true, lines: L4, lh: 0.9, ls: -2 },
  archivoi: { file: "archivoi", italic: true, lines: L4, lh: 0.94, ls: -3 },
};
export const CoverHandC: React.FC<{ font?: string }> = ({ font = "archivoi" }) => {
  const f = COVER_FONTS[font] ?? COVER_FONTS.anton;
  const ref = React.useRef<HTMLDivElement>(null);
  const [k, setK] = React.useState(0);
  const [h] = React.useState(() => delayRender("fit headline"));
  React.useEffect(() => { (document as any).fonts.load(`${f.italic ? "italic " : ""}900 100px CoverFont`).then(() => (document as any).fonts.ready).then(() => {
    const el = ref.current!; setK(Math.min(840 / el.offsetWidth, 450 / el.offsetHeight)); continueRender(h);
  }); }, []);
  return <AbsoluteFill style={{ background: "#000" }}>
    <style>{`@font-face{font-family:CoverFont;font-weight:900;font-style:${f.italic ? "italic" : "normal"};src:url(${staticFile(`fonts/${f.file}.woff2`)}) format("woff2")}`}</style>
    <Photo src="clips/cover-hand-dark.jpg" />
    <AbsoluteFill style={{ background: "radial-gradient(ellipse 75% 55% at 40% 38%, rgba(0,0,0,0) 30%, rgba(0,0,0,.55) 100%)" }} />
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,.3) 0%, rgba(0,0,0,0) 28%, rgba(0,0,0,0) 46%, rgba(0,0,0,.8) 64%, rgba(0,0,0,.92) 100%)" }} />
    <div style={{ position: "absolute", left: PAD, width: 840, top: 910, height: 450, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div ref={ref} style={{ flex: "none", transform: `scale(${k})`, textAlign: "center", fontFamily: "CoverFont", fontWeight: 900, fontStyle: f.italic ? "italic" : "normal", fontSize: 100, lineHeight: f.lh, letterSpacing: f.ls ?? 0, color: "#fff", textTransform: "uppercase", whiteSpace: "nowrap", padding: "0 6px" }}>
        {f.lines.map((t, i) => { const [a, b] = t.includes("|") ? t.split("|") : [t, ""]; return <div key={i}>{a}<span style={{ color: MINT }}>{b}</span></div>; })}
      </div>
    </div>
    <FootLogo />
  </AbsoluteFill>;
};
