import React, { useMemo } from "react";
import { AbsoluteFill, staticFile, useCurrentFrame, interpolate, Easing } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { useThree } from "@react-three/fiber";

// Real 3D test of the advent calendar: physically based materials, an environment
// for reflections, a warm key light with soft shadows. Units: 1 = 10 cm.
const COLS = 4, ROWS = 3, DW = 1, DH = 1.5, GAP = 0.05, DEPTH = 0.9;
const BW = COLS * DW + (COLS + 1) * GAP + 0.24, BH = ROWS * DH + (ROWS + 1) * GAP + 0.24;
const numTex = (n: number) => { const c = document.createElement("canvas"); c.width = 512; c.height = 768; const x = c.getContext("2d")!;
  x.fillStyle = "#1c3d31"; x.fillRect(0, 0, 512, 768);
  for(let i = 0; i < 9000; i++){ x.fillStyle = `rgba(${Math.random() > 0.5 ? 255 : 0},255,220,${Math.random() * 0.035})`; x.fillRect(Math.random() * 512, Math.random() * 768, 2, 2); }
  x.strokeStyle = "#c9a45a"; x.lineWidth = 5; x.strokeRect(26, 26, 460, 716);
  x.fillStyle = "#eadfc4"; x.textAlign = "center"; x.font = "260px DMSerif, Georgia, serif"; x.fillText(String(n), 256, 420);
  x.font = "62px DMSerif, Georgia, serif"; x.fillText("December", 256, 540);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const Env: React.FC = () => { const { gl, scene } = useThree(); useMemo(() => { const p = new THREE.PMREMGenerator(gl); scene.environment = p.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.35; }, [gl, scene]); return null; };

const Scene: React.FC<{ day: number; open: number; lift: number }> = ({ day, open, lift }) => {
  const texs = useMemo(() => Array.from({ length: 12 }, (_, i) => numTex(i + 1)), []);
  const green = useMemo(() => new THREE.MeshStandardMaterial({ color: "#16352a", roughness: 0.82, metalness: 0.02 }), []);
  const gold = useMemo(() => new THREE.MeshStandardMaterial({ color: "#d4ae5c", roughness: 0.28, metalness: 1 }), []);
  const card = useMemo(() => new THREE.MeshStandardMaterial({ color: "#d9c8a2", roughness: 0.9 }), []);
  return <>
    <Env />
    <ambientLight intensity={0.12} color="#ffe2b0" />
    <spotLight position={[-5, 6, 8]} angle={0.5} penumbra={0.9} intensity={260} color="#ffd9a0" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-radius={8} />
    <pointLight position={[5, 1, 5]} intensity={18} color="#9fc0ff" />
    {/* table and back wall */}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -BH / 2 - 0.02, 0]} receiveShadow><planeGeometry args={[40, 40]} /><meshStandardMaterial color="#2a1a10" roughness={0.55} metalness={0.1} /></mesh>
    <mesh position={[0, 4, -5]} receiveShadow><planeGeometry args={[40, 24]} /><meshStandardMaterial color="#1a100a" roughness={1} /></mesh>
    {/* warm bokeh lights behind */}
    {Array.from({ length: 26 }, (_, i) => <mesh key={i} position={[-7 + (i * 2.300) % 14, -1 + ((i * 1.700) % 7), -4.500]}><sphereGeometry args={[0.1, 12, 12]} /><meshBasicMaterial color={i % 3 ? "#ffcf7a" : "#ff8a5a"} /></mesh>)}
    {/* the box: gold frame, green body */}
    <mesh position={[0, 0, -DEPTH / 2]} castShadow receiveShadow material={green}><boxGeometry args={[BW, BH, DEPTH]} /></mesh>
    <mesh position={[0, 0, 0.004]} material={gold}><boxGeometry args={[BW - 0.1, BH - 0.1, 0.02]} /></mesh>
    {Array.from({ length: 12 }, (_, i) => { const c = i % COLS, r = Math.floor(i / COLS); const x = -BW / 2 + 0.12 + GAP + c * (DW + GAP) + DW / 2, y = BH / 2 - 0.12 - GAP - r * (DH + GAP) - DH / 2; const me = i + 1 === day;
      return <group key={i} position={[x, y, 0]}>
        {/* recess */}
        <mesh position={[0, 0, -0.3]}><boxGeometry args={[DW, DH, 0.6]} /><meshStandardMaterial color="#070d0a" roughness={1} side={THREE.BackSide} /></mesh>
        {me ? <pointLight position={[0, 0, -0.1]} intensity={open * 9} color="#ffd27a" distance={5} /> : null}
        {me ? <mesh position={[0, 0, -0.5]}><planeGeometry args={[DW, DH]} /><meshBasicMaterial color="#ffe2a0" /></mesh> : null}
        {/* door, hinged on its left edge */}
        <group position={[-DW / 2, 0, 0.03 + (me ? lift * 0.16 : 0)]} rotation={[0, me ? -open * 2.050 : 0, 0]}>
          <mesh position={[DW / 2, 0, 0]} castShadow receiveShadow><boxGeometry args={[DW, DH, 0.05]} />
            <meshStandardMaterial attach="material-0" color="#cdbb95" roughness={0.9} /><meshStandardMaterial attach="material-1" color="#cdbb95" roughness={0.9} />
            <meshStandardMaterial attach="material-2" color="#cdbb95" roughness={0.9} /><meshStandardMaterial attach="material-3" color="#cdbb95" roughness={0.9} />
            <meshStandardMaterial attach="material-4" map={texs[i]} roughness={0.8} /><primitive attach="material-5" object={card} />
          </mesh>
          <mesh position={[DW - 0.1, 0, 0.04]} castShadow material={gold}><sphereGeometry args={[0.035, 20, 20]} /></mesh>
        </group>
      </group>; })}
  </>;
};
const Cam: React.FC<{ pos: [number, number, number]; look: [number, number, number]; fov: number }> = ({ pos, look, fov }) => { const { camera } = useThree(); const c = camera as THREE.PerspectiveCamera; c.position.set(...pos); c.fov = fov; c.lookAt(...look); c.updateProjectionMatrix(); return null; };

export const Advent3D: React.FC<{ day: number }> = ({ day }) => {
  const f = useCurrentFrame(); const e = (a: number, b: number) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.5, 0, 0.2, 1) });
  const i = day - 1, c = i % COLS, r = Math.floor(i / COLS); const dx = -BW / 2 + 0.12 + GAP + c * (DW + GAP) + DW / 2, dy = BH / 2 - 0.12 - GAP - r * (DH + GAP) - DH / 2;
  const zin = e(40, 90), through = e(110, 170); const L = (a: number, b: number, t: number) => a + (b - a) * t;
  const pos: [number, number, number] = [L(L(4.200, dx + 0.6, zin), dx, through), L(L(1.600, dy + 0.25, zin), dy, through), L(L(21, 6.400, zin), 0.9, through)];
  const look: [number, number, number] = [L(0, dx, zin), L(0, dy, zin), 0];
  return <AbsoluteFill style={{ background: "#0a0705" }}>
    <style>{`@font-face{font-family:DMSerif;src:url(${staticFile("fonts/dmserif.woff2")}) format("woff2")}`}</style>
    <div style={{ fontFamily: "DMSerif", position: "absolute", opacity: 0 }}>1</div>
    <ThreeCanvas width={1080} height={1920} shadows gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.1 }} camera={{ fov: 30, near: 0.1, far: 100 }}>
      <Cam pos={pos} look={look} fov={30} />
      <Scene day={day} open={e(96, 136)} lift={e(84, 98)} />
    </ThreeCanvas>
  </AbsoluteFill>;
};
