import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import clsx from "clsx";
import { Waypoints } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DecisionPicker, EmptyState, ErrorState, LoadingBlock, PageHeader, SeverityBadge } from "../components/ui";
import { api, type GraphEdge, type GraphNode } from "../lib/api";
import { useApi } from "../lib/hooks";

type GData = GraphNode & { dim?: boolean; focus?: boolean } & Record<string, unknown>;

const KIND_STYLE: Record<string, string> = {
  input: "border-blue/50 bg-blue/10",
  source: "border-line bg-raised",
  evidence: "border-line bg-surface",
  model: "border-violet/50 bg-violet/10",
  conflict: "border-warn/50 bg-warn/10",
  policy: "border-cyan/40 bg-cyan/[0.06]",
  decision: "border-cyan bg-deep",
};

function GNode({ data }: NodeProps<Node<GData>>) {
  const d = data;
  const accent = d.kind === "evidence" ? (d.polarity === "risk" ? "border-l-bad" : "border-l-ok") : "";
  return (
    <div className={clsx("w-[210px] rounded-lg border px-3 py-2 text-left shadow-lg shadow-black/20 transition-opacity",
      KIND_STYLE[d.kind], accent && `border-l-[3px] ${accent}`, d.dim && "opacity-20", d.focus && "ring-2 ring-cyan/60", d.duplicate && "border-dashed")}>
      <Handle type="target" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-faint" />
      <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-faint">{d.kind}{d.kind === "evidence" && d.duplicate ? " · duplicate" : ""}</div>
      <div className="mt-0.5 truncate text-[12.5px] font-medium text-fg">{d.label}</div>
      {d.kind === "evidence" && <div className={clsx("font-mono text-[10.5px]", (d.weight ?? 0) > 0 ? "text-bad" : (d.weight ?? 0) < 0 ? "text-ok" : "text-faint")}>{(d.weight ?? 0) > 0 ? "+" : ""}{(d.weight ?? 0).toFixed(2)} · {d.status}</div>}
      {d.kind === "conflict" && <div className="mt-1"><SeverityBadge severity={d.severity ?? "low"} /></div>}
      {d.kind === "decision" && <div className="font-mono text-[10.5px] text-cyan">{d.boundary?.replace(/_/g, " ").toLowerCase()}</div>}
      <Handle type="source" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-faint" />
    </div>
  );
}
const nodeTypes = { g: GNode };

const EDGE_COLOR: Record<string, string> = { risk: "#ff6b5e", legitimacy: "#34d399", conflict: "#f5b440", provenance: "#3a4660", policy: "#00d5ff", duplicate: "#5c6781" };

function build(nodes: GraphNode[], edges: GraphEdge[], focus: string | null) {
  const layers = new Map<number, GraphNode[]>();
  nodes.forEach((n) => layers.set(n.layer, [...(layers.get(n.layer) ?? []), n]));
  const related = new Set<string>();
  if (focus) {
    related.add(focus);
    edges.forEach((e) => { if (e.source === focus) related.add(e.target); if (e.target === focus) related.add(e.source); });
  }
  const rfNodes: Node<GData>[] = nodes.map((n) => {
    const col = layers.get(n.layer)!;
    const i = col.indexOf(n);
    const gap = n.layer === 2 ? 78 : 110;
    return { id: n.id, type: "g", position: { x: n.layer * 280, y: (i - (col.length - 1) / 2) * gap },
      data: { ...n, dim: !!focus && !related.has(n.id), focus: focus === n.id } };
  });
  const rfEdges: Edge[] = edges.map((e) => {
    const on = !focus || e.source === focus || e.target === focus;
    const color = EDGE_COLOR[e.kind] ?? "#3a4660";
    return { id: e.id, source: e.source, target: e.target, label: on && e.kind !== "provenance" ? e.label : undefined,
      animated: on && (e.kind === "risk" || e.kind === "legitimacy" || e.kind === "policy"),
      style: { stroke: color, strokeWidth: e.kind === "provenance" ? 1 : 1.6, opacity: on ? 0.9 : 0.08, strokeDasharray: e.kind === "conflict" || e.kind === "duplicate" ? "4 4" : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 } };
  });
  return { rfNodes, rfEdges };
}

export default function EvidenceGraph() {
  const [params, setParams] = useSearchParams();
  const id = params.get("d");
  const graph = useApi(() => (id ? api.graph(id) : Promise.resolve(null)), [id]);
  const [focus, setFocus] = useState<string | null>(null);
  const { rfNodes, rfEdges } = useMemo(() => graph.data ? build(graph.data.nodes, graph.data.edges, focus) : { rfNodes: [], rfEdges: [] }, [graph.data, focus]);
  const sel = graph.data?.nodes.find((n) => n.id === focus);

  return (
    <div>
      <PageHeader index="04" eyebrow="Evidence graph" title={<>From message<br /><span className="text-mute">to decision, edge by edge.</span></>}
        lead="The real relationship graph stored with each decision: input → sources → evidence → conflicts → policy → decision. Click a node to highlight its relationships."
        actions={<DecisionPicker value={id} onChange={(v) => { setFocus(null); setParams({ d: v }); }} />} />

      {!id && <div className="panel"><EmptyState icon={Waypoints} title="Select a decision to map" body="Choose a decision to render its evidence graph." /></div>}
      {graph.error && <ErrorState message={graph.error} onRetry={graph.reload} />}
      {id && graph.loading && <LoadingBlock rows={4} />}
      {graph.data && (
        <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
          <div className="panel h-[640px] overflow-hidden">
            <ReactFlow nodes={rfNodes} edges={rfEdges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.15 }} minZoom={0.2} maxZoom={1.8}
              onNodeClick={(_, n) => setFocus(n.id === focus ? null : n.id)} onPaneClick={() => setFocus(null)} nodesConnectable={false} proOptions={{ hideAttribution: true }}>
              <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#1f2738" />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable nodeColor={(n) => ({ input: "#477bff", model: "#8b5cf6", conflict: "#f5b440", decision: "#00d5ff", policy: "#00afcf" } as Record<string, string>)[(n.data as unknown as GData).kind] ?? ((n.data as unknown as GData).polarity === "risk" ? "#ff6b5e" : "#34d399")} maskColor="rgba(8,10,16,.7)" />
            </ReactFlow>
          </div>
          <aside className="panel p-5">
            <div className="eyebrow mb-3">Legend</div>
            <ul className="mb-5 space-y-1.5 text-xs text-mute">
              {[["risk", "supports risk"], ["legitimacy", "supports legitimacy"], ["conflict", "conflict (dashed)"], ["policy", "policy → decision"], ["provenance", "provenance / extraction"]].map(([k, l]) => (
                <li key={k} className="flex items-center gap-2"><span className="h-0.5 w-6" style={{ background: EDGE_COLOR[k] }} />{l}</li>
              ))}
            </ul>
            {!sel ? <p className="text-sm text-mute">Select a node to inspect it.</p> : (
              <div>
                <div className="eyebrow mb-1">{sel.kind}</div>
                <h3 className="font-display text-base font-medium">{sel.label}</h3>
                <p className="mt-2 break-words text-sm leading-relaxed text-mute">{typeof sel.detail === "string" ? sel.detail : JSON.stringify(sel.detail)}</p>
                {sel.checks && <ul className="mt-3 space-y-1 text-xs">{sel.checks.map((c) => <li key={c.id} className={c.decisive ? "text-cyan" : c.triggered ? "text-warn" : "text-faint"}>{c.id} {c.name}{c.decisive ? " · decisive" : c.triggered ? " · triggered" : ""}</li>)}</ul>}
                {sel.kind === "evidence" && <Link to={`/evidence?d=${id}`} className="mt-3 inline-block text-xs text-cyan hover:underline">Open in Evidence DNA →</Link>}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
