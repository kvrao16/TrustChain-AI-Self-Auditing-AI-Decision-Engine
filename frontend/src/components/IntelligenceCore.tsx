import { Line, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as THREE from "three";
import type { Overview } from "../lib/api";

type P3 = [number, number, number];
interface NodeInfo { id: string; kind: "decision" | "category"; label: string; sub: string; color: string; pos: P3; size: number; href?: string }

const DECISION_COLOR: Record<string, string> = { APPROVE: "#34d399", REJECT: "#ff6b5e", ESCALATE: "#f5b440" };

function layout(data: Overview): { nodes: NodeInfo[]; links: { a: P3; b: P3; color: string }[] } {
  const nodes: NodeInfo[] = [];
  const pos = new Map<string, P3>();
  const nc = data.categories.length;
  data.categories.forEach((c, i) => {
    const a = (i / Math.max(1, nc)) * Math.PI * 2;
    const p: P3 = [Math.cos(a) * 2.3, Math.sin(a * 2) * 0.45, Math.sin(a) * 2.3];
    pos.set(c.id, p);
    nodes.push({ id: c.id, kind: "category", label: c.label, sub: `${c.count} occurrence(s) · ${c.polarity}`, pos: p,
      color: c.polarity === "risk" ? "#ff8a7f" : "#5eead4", size: 0.07 + Math.min(0.12, c.count * 0.012) });
  });
  const nd = data.decisions.length;
  data.decisions.forEach((d, i) => {
    const a = (i / Math.max(1, nd)) * Math.PI * 2 + 0.3;
    const p: P3 = [Math.cos(a) * 4.1, (i % 2 ? 0.7 : -0.7) + Math.sin(a * 3) * 0.3, Math.sin(a) * 4.1];
    pos.set(d.id, p);
    nodes.push({ id: d.id, kind: "decision", label: `${d.id} · ${d.decision}`, sub: `risk ${d.risk.toFixed(2)} · ${d.conflicts} conflict(s) · ${d.preview}`,
      pos: p, color: DECISION_COLOR[d.decision] ?? "#8d99b3", size: 0.13 + d.risk * 0.08, href: `/replay?d=${d.id}` });
  });
  const links = data.links.filter((l) => pos.has(l.source) && pos.has(l.target)).map((l) => ({
    a: pos.get(l.source)!, b: pos.get(l.target)!, color: l.polarity === "risk" ? "#ff6b5e" : "#34d399",
  }));
  return { nodes, links };
}

function Core({ conflictRatio }: { conflictRatio: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const shell = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (ref.current) { ref.current.rotation.y += dt * 0.25; ref.current.rotation.x += dt * 0.08; }
    if (shell.current) shell.current.rotation.y -= dt * 0.12;
  });
  return (
    <group>
      <mesh ref={ref}>
        <icosahedronGeometry args={[0.85, 1]} />
        <meshStandardMaterial color="#0b1424" emissive="#00d5ff" emissiveIntensity={0.35 + conflictRatio * 0.4} metalness={0.6} roughness={0.25} flatShading />
      </mesh>
      <mesh ref={shell}>
        <icosahedronGeometry args={[1.15, 1]} />
        <meshBasicMaterial color="#8b5cf6" wireframe transparent opacity={0.22} />
      </mesh>
    </group>
  );
}

function Particles() {
  const ref = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const n = 420;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 2 + Math.random() * 5;
      const t = Math.random() * Math.PI * 2;
      const p = (Math.random() - 0.5) * 2.4;
      arr.set([Math.cos(t) * r, p, Math.sin(t) * r], i * 3);
    }
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    return g;
  }, []);
  useFrame((_, dt) => { if (ref.current) ref.current.rotation.y += dt * 0.02; });
  return <points ref={ref} geometry={geo}><pointsMaterial size={0.02} color="#7dd3fc" transparent opacity={0.45} /></points>;
}

function NodeMesh({ n, active, onHover, onSelect }: { n: NodeInfo; active: boolean; onHover: (n: NodeInfo | null) => void; onSelect: (n: NodeInfo) => void }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (!ref.current) return;
    const s = active ? 1.6 : 1;
    ref.current.scale.lerp(new THREE.Vector3(s, s, s), 0.15);
  });
  return (
    <mesh ref={ref} position={n.pos}
      onPointerOver={(e) => { e.stopPropagation(); onHover(n); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { onHover(null); document.body.style.cursor = ""; }}
      onClick={(e) => { e.stopPropagation(); onSelect(n); }}>
      {n.kind === "decision" ? <octahedronGeometry args={[n.size, 0]} /> : <sphereGeometry args={[n.size, 20, 20]} />}
      <meshStandardMaterial color={n.color} emissive={n.color} emissiveIntensity={active ? 1.1 : 0.55} />
    </mesh>
  );
}

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch { return false; }
}

function Fallback2D({ nodes, links, onSelect }: { nodes: NodeInfo[]; links: { a: P3; b: P3; color: string }[]; onSelect: (n: NodeInfo) => void }) {
  const s = (p: P3) => [250 + p[0] * 50, 200 + p[2] * 40] as const;
  return (
    <svg viewBox="0 0 500 400" className="h-full w-full" role="img" aria-label="Evidence intelligence map (2D fallback)">
      {links.map((l, i) => { const [x1, y1] = s(l.a); const [x2, y2] = s(l.b); return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={l.color} strokeOpacity={0.25} />; })}
      <circle cx={250} cy={200} r={28} fill="#0b1424" stroke="#00d5ff" />
      {nodes.map((n) => { const [x, y] = s(n.pos); return <circle key={n.id} cx={x} cy={y} r={n.kind === "decision" ? 7 : 5} fill={n.color} className="cursor-pointer" onClick={() => onSelect(n)}><title>{n.label}</title></circle>; })}
    </svg>
  );
}

export default function IntelligenceCore({ data }: { data: Overview }) {
  const { nodes, links } = useMemo(() => layout(data), [data]);
  const [hover, setHover] = useState<NodeInfo | null>(null);
  const [selected, setSelected] = useState<NodeInfo | null>(null);
  const webgl = useMemo(hasWebGL, []);
  const conflictRatio = data.decisions.length ? data.decisions.filter((d) => d.conflicts > 0).length / data.decisions.length : 0;
  const focus = selected ?? hover;
  const connected = useMemo(() => {
    if (!focus) return new Set<string>();
    const ids = new Set([focus.id]);
    data.links.forEach((l) => { if (l.source === focus.id) ids.add(l.target); if (l.target === focus.id) ids.add(l.source); });
    return ids;
  }, [focus, data.links]);

  return (
    <div className="relative h-[440px] w-full overflow-hidden rounded-lg">
      {webgl ? (
        <Canvas camera={{ position: [0, 3.2, 8.2], fov: 48 }} dpr={[1, 1.75]} onPointerMissed={() => setSelected(null)}>
          <color attach="background" args={["#0a0e17"]} />
          <fog attach="fog" args={["#0a0e17", 8, 16]} />
          <ambientLight intensity={0.35} />
          <pointLight position={[0, 0, 0]} intensity={18} color="#00d5ff" distance={9} />
          <pointLight position={[6, 6, 4]} intensity={30} color="#8b5cf6" />
          <Core conflictRatio={conflictRatio} />
          <Particles />
          {links.map((l, i) => (
            <Line key={i} points={[l.a, l.b]} color={l.color} lineWidth={1} transparent
              opacity={focus ? 0.06 : 0.22} />
          ))}
          {focus && data.links.filter((l) => l.source === focus.id || l.target === focus.id).map((l, i) => {
            const a = nodes.find((n) => n.id === l.source)?.pos; const b = nodes.find((n) => n.id === l.target)?.pos;
            return a && b ? <Line key={`h${i}`} points={[a, b]} color={l.polarity === "risk" ? "#ff6b5e" : "#34d399"} lineWidth={2.2} /> : null;
          })}
          {nodes.map((n) => (
            <Line key={`c${n.id}`} points={[[0, 0, 0], n.pos]} color="#00d5ff" lineWidth={0.5} transparent opacity={n.kind === "category" ? 0.12 : 0} />
          ))}
          {nodes.map((n) => <NodeMesh key={n.id} n={n} active={connected.has(n.id)} onHover={setHover} onSelect={setSelected} />)}
          <OrbitControls enablePan={false} minDistance={5} maxDistance={13} autoRotate={!focus} autoRotateSpeed={0.45} enableDamping />
        </Canvas>
      ) : (
        <Fallback2D nodes={nodes} links={links} onSelect={setSelected} />
      )}

      <div className="pointer-events-none absolute left-4 top-4 font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
        {webgl ? "drag to orbit · hover / click a node" : "WebGL unavailable · 2D fallback"}
      </div>
      <div className="pointer-events-none absolute bottom-4 left-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-mute">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rotate-45 bg-ok" />approve</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rotate-45 bg-bad" />reject</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rotate-45 bg-warn" />escalate</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#ff8a7f]" />risk evidence</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#5eead4]" />legitimacy evidence</span>
      </div>
      {focus && (
        <div className="absolute right-4 top-4 w-72 rounded-xl border border-line bg-deep/90 p-4 backdrop-blur-md">
          <div className="eyebrow mb-1">{focus.kind === "decision" ? "Decision node" : "Evidence category"}</div>
          <div className="text-sm font-medium text-fg">{focus.label}</div>
          <p className="mt-1 text-xs leading-relaxed text-mute">{focus.sub}</p>
          <p className="mt-2 font-mono text-[10.5px] text-faint">{connected.size - 1} connection(s)</p>
          {selected?.href && <Link to={selected.href} className="mt-3 inline-block text-xs text-cyan hover:underline">Open in Decision Replay →</Link>}
        </div>
      )}
    </div>
  );
}
