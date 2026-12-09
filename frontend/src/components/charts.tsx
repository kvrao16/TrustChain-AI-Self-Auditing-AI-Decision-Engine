// Shared chart pieces. Series colours were checked with the dataviz palette validator
// against the dark surface (#151B28): series-1 #00AFCF, series-2 #9B6CF7, series-3 #D9870B.
export const SERIES = ["#00afcf", "#9b6cf7", "#d9870b"];
export const AXIS = { stroke: "#3a4660", tick: { fill: "#8d99b3", fontSize: 11, fontFamily: "JetBrains Mono Variable" } };
export const GRID = { stroke: "#1f2738", strokeDasharray: "0", vertical: false };

interface TipProps { active?: boolean; label?: string | number; payload?: { name?: string; value?: number | string; color?: string; payload?: Record<string, unknown> }[]; fmt?: (v: number) => string }

export function ChartTip({ active, label, payload, fmt }: TipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-deep/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      {label !== undefined && <div className="mb-1 font-mono text-[10.5px] text-faint">{label}</div>}
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2 text-fg">
          <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
          <span className="text-mute">{p.name}</span>
          <span className="num ml-auto pl-3 font-mono">{typeof p.value === "number" ? (fmt ? fmt(p.value) : p.value) : p.value}</span>
        </div>
      ))}
    </div>
  );
}
