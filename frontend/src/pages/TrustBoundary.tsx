import clsx from "clsx";
import { motion } from "motion/react";
import { CircleQuestionMark, ShieldEllipsis, UserCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { BoundaryBadge, DecisionBadge, EmptyState, ErrorState, LoadingBlock, PageHeader, fadeUp, stagger } from "../components/ui";
import { api } from "../lib/api";
import { pct, useApi, when } from "../lib/hooks";

export default function TrustBoundary() {
  const list = useApi(() => api.trustBoundary(), []);
  const stats = useApi(() => api.stats(), []);
  const [filter, setFilter] = useState<"all" | "pending" | "HUMAN_REVIEW_REQUIRED" | "INSUFFICIENT_EVIDENCE">("pending");
  const items = (list.data ?? []).filter((d) => filter === "all" ? true : filter === "pending" ? d.review_status === "pending" : d.trust_boundary === filter);
  const b = stats.data?.by_boundary;

  return (
    <div>
      <PageHeader index="08" eyebrow="Trust boundary" title={<>Knowing when<br /><span className="text-mute">not to decide.</span></>}
        lead="When evidence is contradictory, missing or only model-based, TrustChain abstains from automatic action and explains why a human must decide." />

      {b && (
        <section className="mb-6 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3">
          {([["DECISION_AVAILABLE", ShieldEllipsis, "text-cyan", "Automatic decision was permitted"], ["HUMAN_REVIEW_REQUIRED", UserCheck, "text-warn", "Conflicts, disagreement or weak support"], ["INSUFFICIENT_EVIDENCE", CircleQuestionMark, "text-violet", "Too little verifiable information"]] as const).map(([k, Icon, cls, note]) => (
            <div key={k} className="bg-surface px-6 py-5">
              <div className={clsx("mb-3 flex items-center gap-2 text-sm font-medium", cls)}><Icon size={16} />{k.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</div>
              <div className="num font-display text-4xl font-semibold">{b[k]}</div>
              <div className="mt-1 text-xs text-mute">{note}</div>
            </div>
          ))}
        </section>
      )}

      <div className="mb-4 flex flex-wrap gap-1.5">
        {([["pending", "Awaiting review"], ["HUMAN_REVIEW_REQUIRED", "Human review required"], ["INSUFFICIENT_EVIDENCE", "Insufficient evidence"], ["all", "All abstentions"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={clsx("rounded-full border px-3 py-1 text-xs transition", filter === k ? "border-cyan/50 bg-cyan/10 text-fg" : "border-line text-mute hover:text-fg")}>{l}</button>
        ))}
      </div>

      {list.error && <ErrorState message={list.error} onRetry={list.reload} />}
      {list.loading && <LoadingBlock rows={3} />}
      {!list.loading && items.length === 0 && <div className="panel"><EmptyState icon={ShieldEllipsis} title="Nothing behind the boundary" body="No decisions in this view require human intervention. Scenarios B and C demonstrate abstention." /></div>}

      <motion.ul variants={stagger} initial="hidden" animate="show" className="space-y-3">
        {items.map((d) => (
          <motion.li key={d.id} variants={fadeUp} className="panel grid gap-5 p-5 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-3">
                <Link to={`/replay?d=${d.id}`} className="font-mono text-xs text-cyan hover:underline">{d.id}</Link>
                <DecisionBadge decision={d.decision} /><BoundaryBadge boundary={d.trust_boundary} />
                <span className={clsx("rounded px-1.5 py-0.5 font-mono text-[10px] uppercase", d.review_status === "pending" ? "bg-warn/10 text-warn" : "bg-ok/10 text-ok")}>{d.review_status === "pending" ? "review pending" : `reviewed → ${d.human_decision}`}</span>
                <span className="ml-auto font-mono text-[11px] text-faint">{when(d.created_at)}</span>
              </div>
              <p className="text-sm leading-relaxed text-fg/90">“{d.input_preview}{d.input_preview.length >= 140 ? "…" : ""}”</p>
              <div className="mt-3 flex gap-4 font-mono text-[11px] text-mute">
                <span>risk {d.combined_risk.toFixed(2)}</span><span>confidence {d.decision_confidence.toFixed(2)}</span><span>completeness {pct(d.completeness)}</span><span>{d.open_conflicts} open conflict(s)</span>
              </div>
              <div className="mt-4 flex gap-2">
                <Link to={`/replay?d=${d.id}`} className="btn-ghost text-xs">Review & record outcome</Link>
                <Link to={`/conflicts?d=${d.id}`} className="btn-ghost text-xs">Conflicts</Link>
                <Link to={`/lab?d=${d.id}`} className="btn-ghost text-xs">What would change it?</Link>
              </div>
            </div>
            <div className="border-line-soft lg:border-l lg:pl-5">
              <div className="eyebrow mb-2">Why human intervention is required</div>
              <ul className="space-y-2">
                {d.reasons.map((r) => (
                  <li key={r.id} className="text-sm"><span className="mr-2 font-mono text-xs text-warn">{r.id}</span><span className="text-fg">{r.name}</span><p className="mt-0.5 text-xs leading-relaxed text-mute">{r.detail}</p></li>
                ))}
              </ul>
              {d.missing.length > 0 && <p className="mt-3 text-xs text-mute"><span className="text-violet">Missing:</span> {d.missing.map((m) => m.label).join(", ")}</p>}
            </div>
          </motion.li>
        ))}
      </motion.ul>
    </div>
  );
}
