import { motion } from "motion/react";
import { ArrowRight, Orbit, ScanSearch } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS, ChartTip, GRID, SERIES } from "../components/charts";
import {
  BoundaryBadge, DecisionBadge, EmptyState, ErrorState, IdLink, LoadingBlock, PageHeader, Panel, Skeleton, stagger,
} from "../components/ui";
import { api } from "../lib/api";
import { pct, titleCase, useApi, when } from "../lib/hooks";

const IntelligenceCore = lazy(() => import("../components/IntelligenceCore"));
const RISK_STEPS = ["#cce3fd", "#84b9f3", "#338ced", "#1b64be"]; // sequential blue ramp, low → critical (validated reference ramp)

export default function Dashboard() {
  const stats = useApi(() => api.stats(), []);
  const overview = useApi(() => api.overview(), []);
  const metrics = useApi(() => api.metrics(), []);
  const s = stats.data;
  const [loadingDemo, setLoadingDemo] = useState(false);
  const loadDemo = async () => {
    setLoadingDemo(true);
    try {
      const r = await api.loadDemo();
      toast.success(`${r.created.length} demo decisions created`, { description: r.created.map((c) => `${c.scenario}: ${c.decision}`).join(" · ") });
      void stats.reload(); void overview.reload(); void metrics.reload();
    } catch (e) { toast.error("Could not load demo data", { description: String(e instanceof Error ? e.message : e) }); }
    finally { setLoadingDemo(false); }
  };

  if (stats.error) return <><PageHeader index="01" eyebrow="Overview" title="Decision intelligence" /><ErrorState message={stats.error} onRetry={stats.reload} /></>;

  const empty = s && s.total_analyses === 0;
  const kpis = s ? [
    { k: "Total analyses", v: s.total_analyses, note: s.avg_confidence !== null ? `avg confidence ${pct(s.avg_confidence)}` : "—" },
    { k: "High-risk assessments", v: s.high_risk, note: "combined risk ≥ 0.65" },
    { k: "Awaiting human review", v: s.review_required, note: `${s.open_conflicts} open conflict(s)`, to: "/boundary" },
    { k: "Verified outcomes", v: s.verified_outcomes, note: "labelled by analysts", to: "/health" },
  ] : [];
  const offline = metrics.data?.offline_test?.test_metrics.overall;
  const live = metrics.data?.model_on_verified;

  return (
    <div>
      <PageHeader index="01" eyebrow="Overview"
        title={<>Why should we trust<br />this AI decision?</>}
        lead="TrustChain records the evidence, provenance, conflicts, confidence and policy behind every automated decision, and learns from verified outcomes."
        actions={<Link to="/analyze" className="btn-primary"><ScanSearch size={15} />New analysis</Link>} />

      <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-6">
        {/* KPI strip: one ruled band rather than four floating cards */}
        <motion.section variants={{ hidden: { opacity: 0 }, show: { opacity: 1 } }} className="panel grid grid-cols-2 divide-line-soft lg:grid-cols-4 lg:divide-x">
          {s ? kpis.map((x) => {
            const body = (
              <div className="group px-6 py-5">
                <div className="eyebrow mb-3">{x.k}</div>
                <div className="flex items-end justify-between">
                  <span className="num font-display text-[40px] font-semibold leading-none tracking-tight">{x.v}</span>
                  {x.to && <ArrowRight size={16} className="mb-1 text-faint transition group-hover:translate-x-0.5 group-hover:text-cyan" />}
                </div>
                <div className="mt-2 text-xs text-mute">{x.note}</div>
              </div>
            );
            return x.to ? <Link key={x.k} to={x.to} className="transition hover:bg-raised/40">{body}</Link> : <div key={x.k}>{body}</div>;
          }) : Array.from({ length: 4 }).map((_, i) => <div key={i} className="p-6"><Skeleton className="h-16" /></div>)}
        </motion.section>

        {empty && (
          <div className="panel">
            <EmptyState icon={Orbit} title="No decisions recorded yet" body="Run a demonstration scenario in the Message Analyzer. Every statistic on this page is computed from stored decisions; nothing is pre-filled."
              action={<div className="flex flex-wrap justify-center gap-2">
                <button className="btn-primary" onClick={loadDemo} disabled={loadingDemo}>{loadingDemo ? "Running scenarios…" : "Load the 4 demo scenarios"}</button>
                <Link to="/guide" className="btn-ghost">How does it work?</Link>
                <Link to="/analyze" className="btn-ghost">Open Analyzer</Link>
              </div>} />
          </div>
        )}

        {!empty && (
          <div className="grid gap-6 xl:grid-cols-[1.45fr_1fr]">
            <Panel kicker="3D evidence intelligence" title="Decision core · recent decisions and the evidence that drove them" pad={false}>
              <div className="p-2">
                {overview.data ? (
                  <Suspense fallback={<Skeleton className="h-[440px]" />}><IntelligenceCore data={overview.data} /></Suspense>
                ) : <Skeleton className="h-[440px]" />}
              </div>
            </Panel>

            <Panel kicker="Audit trail" title="Recent decisions" pad={false} actions={<Link to="/replay" className="text-xs text-cyan hover:underline">Replay →</Link>}>
              {!s ? <div className="p-5"><LoadingBlock /></div> : (
                <ul className="divide-y divide-line-soft">
                  {s.recent.map((d) => (
                    <li key={d.id} className="px-5 py-3.5 transition hover:bg-raised/40">
                      <div className="flex items-center justify-between gap-3">
                        <IdLink id={d.id} to={`/replay?d=${d.id}`} />
                        <DecisionBadge decision={d.decision} />
                      </div>
                      <p className="mt-1.5 line-clamp-1 text-sm text-fg/85">{d.input_preview}</p>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-faint">
                        <BoundaryBadge boundary={d.trust_boundary} />
                        <span className="font-mono">{when(d.created_at)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        )}

        {s && !empty && (
          <div className="grid gap-6 lg:grid-cols-3">
            <Panel kicker="Activity" title="Analyses per day · last 14 days">
              <div className="h-48">
                <ResponsiveContainer>
                  <AreaChart data={s.activity} margin={{ left: -24, right: 4, top: 8 }}>
                    <defs><linearGradient id="act" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.35} /><stop offset="100%" stopColor={SERIES[0]} stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid {...GRID} />
                    <XAxis dataKey="date" {...AXIS} tickFormatter={(v: string) => v.slice(5)} interval={3} />
                    <YAxis {...AXIS} allowDecimals={false} />
                    <Tooltip content={<ChartTip />} cursor={{ stroke: "#3a4660" }} />
                    <Area type="monotone" dataKey="count" name="Analyses" stroke={SERIES[0]} strokeWidth={2} fill="url(#act)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <Panel kicker="Risk distribution" title="Decisions by risk level">
              <div className="h-48">
                <ResponsiveContainer>
                  <BarChart data={(["low", "medium", "high", "critical"] as const).map((k, i) => ({ level: k, count: s.by_risk_level[k], fill: RISK_STEPS[i] }))} margin={{ left: -24, top: 8 }}>
                    <CartesianGrid {...GRID} />
                    <XAxis dataKey="level" {...AXIS} />
                    <YAxis {...AXIS} allowDecimals={false} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: "#ffffff08" }} />
                    <Bar dataKey="count" name="Decisions" radius={[4, 4, 0, 0]} maxBarSize={44}>{RISK_STEPS.map((c) => <Cell key={c} fill={c} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 flex gap-4 text-[11px] text-mute">
                {(["APPROVE", "REJECT", "ESCALATE"] as const).map((k) => <span key={k} className="flex items-center gap-1.5"><DecisionBadge decision={k} /><span className="num font-mono">{s.by_decision[k]}</span></span>)}
              </div>
            </Panel>

            <Panel kicker="Model performance" title="Measured, not assumed" actions={<Link to="/health" className="text-xs text-cyan hover:underline">Health →</Link>}>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="eyebrow mb-1">Held-out test set · {offline?.n ?? "—"} messages</dt>
                  <dd className="num flex gap-5 font-mono text-fg"><span>F1 {offline?.f1 ?? "—"}</span><span>Prec {offline?.precision ?? "—"}</span><span>Rec {offline?.recall ?? "—"}</span></dd>
                </div>
                <div>
                  <dt className="eyebrow mb-1">Verified outcomes · {live?.n ?? 0} labelled</dt>
                  <dd className="num font-mono text-fg">{live && live.n > 0 ? <span className="flex gap-5"><span>Acc {pct(live.accuracy)}</span><span>FPR {pct(live.false_positive_rate)}</span></span> : <span className="text-mute">No verified outcomes yet</span>}</dd>
                </div>
                <div>
                  <dt className="eyebrow mb-1">Top evidence categories</dt>
                  <dd className="flex flex-wrap gap-1.5">{s.evidence_categories.slice(0, 6).map((c) => <span key={c.category} className="rounded border border-line px-1.5 py-0.5 font-mono text-[10.5px] text-mute">{titleCase(c.category)} · {c.count}</span>)}</dd>
                </div>
              </dl>
            </Panel>
          </div>
        )}
      </motion.div>
    </div>
  );
}
