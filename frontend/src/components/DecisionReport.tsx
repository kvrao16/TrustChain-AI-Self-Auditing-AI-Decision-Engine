import clsx from "clsx";
import { motion } from "motion/react";
import { CircleCheck, CircleX, Download, Dna, FlaskConical, Rewind, Waypoints } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { DecisionDetail, EvidenceItem } from "../lib/api";
import { num, pct, when } from "../lib/hooks";
import {
  BoundaryBadge, DecisionBadge, HighlightedMessage, Meter, Panel, Polarity, SeverityBadge, StatusTag, stagger,
} from "./ui";

export function ContributionBars({ items }: { items: { feature: string; contribution: number; tfidf: number; coefficient: number }[] }) {
  const max = Math.max(0.01, ...items.map((i) => Math.abs(i.contribution)));
  if (!items.length) return <p className="text-sm text-mute">No vocabulary features matched: the model only had its intercept to go on.</p>;
  return (
    <div className="space-y-1.5">
      <div className="mb-2 flex justify-between font-mono text-[10px] uppercase tracking-wider text-faint">
        <span>← toward legitimate</span><span>toward suspicious →</span>
      </div>
      {items.map((c) => {
        const w = (Math.abs(c.contribution) / max) * 50;
        const pos = c.contribution > 0;
        return (
          <div key={c.feature} className="group grid grid-cols-[1fr_auto] items-center gap-3" title={`tf-idf ${c.tfidf} × coefficient ${c.coefficient} = ${c.contribution}`}>
            <div className="relative h-6 rounded bg-deep/70">
              <div className="absolute inset-y-0 left-1/2 w-px bg-line" />
              <motion.div initial={{ width: 0 }} animate={{ width: `${w}%` }} transition={{ duration: 0.6 }}
                className={clsx("absolute inset-y-1 rounded-[3px]", pos ? "left-1/2 bg-bad/70" : "right-1/2 bg-ok/70")} />
              <span className={clsx("absolute top-1/2 -translate-y-1/2 font-mono text-[11px] text-fg", pos ? "right-[52%]" : "left-[52%]")}>{c.feature}</span>
            </div>
            <span className="num w-14 text-right font-mono text-xs text-mute group-hover:text-fg">{c.contribution > 0 ? "+" : ""}{c.contribution.toFixed(2)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function EvidenceRow({ e, active, onClick }: { e: EvidenceItem; active?: boolean; onClick?: () => void }) {
  return (
    <button onClick={onClick} className={clsx("w-full rounded-lg border px-3.5 py-3 text-left transition",
      active ? "border-cyan/40 bg-cyan/[0.04]" : "border-transparent hover:border-line hover:bg-raised/40", e.duplicate_of && "opacity-55")}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Polarity polarity={e.polarity} small />
          <span className="truncate text-sm font-medium text-fg">{e.label}</span>
          {e.duplicate_of && <span className="rounded bg-raised px-1.5 font-mono text-[10px] text-mute">duplicate</span>}
        </div>
        <span className={clsx("num shrink-0 font-mono text-xs", e.effective_weight > 0 ? "text-bad" : e.effective_weight < 0 ? "text-ok" : "text-faint")}>
          {e.source === "model" ? "model" : `${e.effective_weight > 0 ? "+" : ""}${e.effective_weight.toFixed(2)}`}
        </span>
      </div>
      <div className="mt-1 truncate font-mono text-[11px] text-faint">{e.id} · {e.extraction_method} · “{e.text_span}”</div>
    </button>
  );
}

export default function DecisionReport({ d }: { d: DecisionDetail }) {
  const t = d.trace;
  const c = t.confidence;
  const [active, setActive] = useState<string | null>(null);
  const activeEv = d.evidence.find((e) => e.id === active) ?? null;
  const ruleEvidence = d.evidence.filter((e) => e.source !== "model");
  const exportUrl = `/api/decisions/${d.id}/trace`;

  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-5">
      {/* Verdict band */}
      <motion.section variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }}
        className="panel relative overflow-hidden">
        <div className={clsx("absolute inset-y-0 left-0 w-1", d.decision === "REJECT" ? "bg-bad" : d.decision === "APPROVE" ? "bg-ok" : "bg-warn")} />
        <div className="grid gap-6 p-6 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <div className="eyebrow mb-3">Decision · {d.id} · {when(d.created_at)}</div>
            <div className="flex flex-wrap items-center gap-4">
              <DecisionBadge decision={d.decision} size="lg" />
              <BoundaryBadge boundary={d.trust_boundary} />
            </div>
            {d.plain_summary && (
              <div className="mt-4 rounded-lg border border-cyan/25 bg-cyan/[0.05] px-4 py-3">
                <div className="eyebrow mb-1 text-cyan/80">In simple words</div>
                <p className="text-[15px] leading-relaxed text-fg">{d.plain_summary}</p>
              </div>
            )}
            <details className="mt-3 text-[13px] text-mute">
              <summary className="cursor-pointer select-none text-xs text-faint hover:text-mute">Technical explanation</summary>
              <p className="mt-2 leading-relaxed">{d.explanation}</p>
            </details>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link className="btn-ghost text-xs" to={`/evidence?d=${d.id}`}><Dna size={14} />Evidence DNA</Link>
              <Link className="btn-ghost text-xs" to={`/graph?d=${d.id}`}><Waypoints size={14} />Graph</Link>
              <Link className="btn-ghost text-xs" to={`/lab?d=${d.id}`}><FlaskConical size={14} />Sensitivity Lab</Link>
              <Link className="btn-ghost text-xs" to={`/replay?d=${d.id}`}><Rewind size={14} />Replay</Link>
              <a className="btn-ghost text-xs" href={exportUrl} download><Download size={14} />Trace JSON</a>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-line-soft lg:border-l lg:pl-6">
            <Meter label="Model probability · P(suspicious)" value={c.model_probability} tone="violet" hint="Raw logistic-regression output; not separately calibrated" />
            <Meter label="Rule-evidence score" value={c.rule_score} tone="cyan" hint="sigmoid(sum of effective evidence weights)" />
            <Meter label="Combined risk" value={c.combined_risk} tone={c.combined_risk >= 0.65 ? "bad" : c.combined_risk <= 0.3 ? "ok" : "warn"} />
            <Meter label="Decision confidence" value={c.decision_confidence} tone="cyan" hint={c.formula} />
            <Meter label="Evidence quality" value={c.evidence_quality} tone="ok" />
            <Meter label="Completeness" value={c.completeness} tone="ok" />
            <div className="col-span-2 flex flex-wrap gap-x-5 gap-y-1 border-t border-line-soft pt-3 font-mono text-[11px] text-faint">
              <span>uncertainty {num(c.uncertainty)}</span><span>agreement {num(c.agreement)}</span>
              <span>conflict penalty −{num(c.conflict_penalty)}</span><span>entropy {num(c.model_entropy_bits)} bits</span>
              {d.latency_ms != null && <span>engine time {d.latency_ms.toFixed(1)} ms</span>}
            </div>
          </div>
        </div>
      </motion.section>

      <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
        <Panel kicker="Input · provenance" title="Message under investigation">
          <HighlightedMessage text={d.input_text} evidence={d.evidence} activeId={active} onSelect={setActive} />
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line-soft pt-4 font-mono text-[11px] text-mute">
            {Object.keys(d.input_metadata).length === 0 && <span className="text-faint">no sender metadata supplied</span>}
            {Object.entries(d.input_metadata).map(([k, v]) => <span key={k} className="rounded border border-line px-2 py-0.5">{k}: {v}</span>)}
          </div>
        </Panel>

        <Panel kicker={`${ruleEvidence.length} items + model`} title="Extracted evidence" pad={false}>
          <div className="max-h-[360px] space-y-0.5 overflow-y-auto p-2">
            {d.evidence.map((e) => <EvidenceRow key={e.id} e={e} active={active === e.id} onClick={() => setActive(active === e.id ? null : e.id)} />)}
          </div>
          {activeEv && (
            <div className="border-t border-line-soft bg-deep/50 p-4 text-sm">
              <div className="mb-2 flex flex-wrap items-center gap-2"><StatusTag status={activeEv.verification_status} /><span className="font-mono text-[11px] text-faint">reliability {num(activeEv.reliability)} · base weight {num(activeEv.weight)}</span></div>
              <p className="leading-relaxed text-mute">{activeEv.explanation}</p>
              {activeEv.duplicate_reason && <p className="mt-2 text-xs text-warn">Duplicate: {activeEv.duplicate_reason}</p>}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel kicker={`${t.model.name} v${t.model.version}`} title="Why the model scored it this way">
          <ContributionBars items={t.model.top_contributions} />
          <p className="mt-4 text-xs leading-relaxed text-faint">Exact linear contributions (tf-idf × coefficient) to the log-odds {num(t.model.log_odds)}; intercept {num(t.model.intercept)}. {c.calibration_note}</p>
        </Panel>

        <Panel kicker={`policy ${d.policy_version}`} title="Policy evaluation">
          <ol className="space-y-2">
            {t.policy.result.checks.map((p) => (
              <li key={p.id} className={clsx("rounded-lg border px-3 py-2.5", p.decisive ? "border-cyan/40 bg-cyan/[0.04]" : "border-line-soft")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-fg"><span className="mr-2 font-mono text-xs text-faint">{p.id}</span>{p.name}</span>
                  {p.decisive ? <span className="font-mono text-[10px] uppercase tracking-wider text-cyan">decisive</span>
                    : p.triggered ? <span className="font-mono text-[10px] uppercase text-warn">triggered</span>
                      : <span className="font-mono text-[10px] uppercase text-faint">not triggered</span>}
                </div>
                {(p.decisive || p.triggered) && <p className="mt-1.5 text-xs leading-relaxed text-mute">{p.detail}</p>}
              </li>
            ))}
          </ol>
        </Panel>

        <Panel kicker="Conflict radar · information" title="Conflicts & missing information">
          {d.conflicts.length === 0 ? <p className="mb-4 flex items-center gap-2 text-sm text-mute"><CircleCheck size={15} className="text-ok" />No conflicting evidence detected.</p> : (
            <ul className="mb-4 space-y-2">
              {d.conflicts.map((cf) => (
                <li key={cf.id} className="rounded-lg border border-line-soft p-3">
                  <div className="mb-1 flex items-center gap-2"><SeverityBadge severity={cf.severity} /><span className="font-mono text-[11px] text-faint">{cf.rule}</span></div>
                  <p className="text-xs leading-relaxed text-mute">{cf.explanation}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="eyebrow mb-2">Information checklist · completeness {pct(c.completeness)}</div>
          <ul className="space-y-1.5">
            {t.information_checks.map((ch) => (
              <li key={ch.key} className="flex items-start gap-2 text-sm" title={ch.why}>
                {ch.present ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-ok" /> : <CircleX size={15} className="mt-0.5 shrink-0 text-warn" />}
                <span className={ch.present ? "text-mute" : "text-fg"}>{ch.label}{!ch.present && <span className="block text-xs text-faint">{ch.why}</span>}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </motion.div>
  );
}
