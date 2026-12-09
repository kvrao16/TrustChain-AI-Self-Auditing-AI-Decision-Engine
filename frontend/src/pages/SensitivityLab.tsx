import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, FlaskConical, Play, Plus, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  BoundaryBadge, DecisionBadge, DecisionPicker, EmptyState, LoadingBlock, PageHeader, Panel, Polarity, stagger,
} from "../components/ui";
import { api, type SimulationResult } from "../lib/api";
import { num, useApi } from "../lib/hooks";

function Delta({ label, before, after }: { label: string; before: number; after: number }) {
  const d = after - before;
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-line-soft py-2.5 last:border-0">
      <div>
        <div className="text-xs text-mute">{label}</div>
        <div className="relative mt-2 h-1.5 rounded-full bg-deep">
          <div className="absolute inset-y-0 left-0 rounded-full bg-faint/60" style={{ width: `${before * 100}%` }} />
          <motion.div initial={{ width: `${before * 100}%` }} animate={{ width: `${after * 100}%` }} transition={{ duration: 0.7 }}
            className="absolute inset-y-0 left-0 rounded-full bg-cyan/80 mix-blend-screen" />
        </div>
      </div>
      <div className="num w-36 text-right font-mono text-xs">
        <span className="text-faint">{num(before, 3)}</span> <ArrowRight size={11} className="inline text-faint" /> <span className="text-fg">{num(after, 3)}</span>
        <span className={clsx("ml-2", d > 0.0005 ? "text-bad" : d < -0.0005 ? "text-ok" : "text-faint")}>{d >= 0 ? "+" : ""}{d.toFixed(3)}</span>
      </div>
    </div>
  );
}

export default function SensitivityLab() {
  const [params, setParams] = useSearchParams();
  const id = params.get("d");
  const decision = useApi(() => (id ? api.decision(id) : Promise.resolve(null)), [id]);
  const catalog = useApi(() => api.catalog(), []);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<string[]>([]);
  const [sender, setSender] = useState<string>("");
  const [rejectT, setRejectT] = useState<number | null>(null);
  const [approveT, setApproveT] = useState<number | null>(null);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const d = decision.data;

  const reset = () => { setExcluded(new Set()); setAdded([]); setSender(""); setRejectT(null); setApproveT(null); setResult(null); };
  useEffect(reset, [id]);

  const policy = d?.trace.policy.config as Record<string, number> | undefined;
  const editable = useMemo(() => (d ? d.evidence.filter((e) => e.source !== "model") : []), [d]);
  const changes = excluded.size + added.length + (sender ? 1 : 0) + (rejectT !== null ? 1 : 0) + (approveT !== null ? 1 : 0);

  const run = async () => {
    if (!d) return;
    setBusy(true);
    try {
      const overrides: Record<string, number> = {};
      if (rejectT !== null) overrides.reject_threshold = rejectT;
      if (approveT !== null) overrides.approve_threshold = approveT;
      const r = await api.simulate(d.id, { exclude_evidence_ids: [...excluded], add_evidence_categories: added,
        sender_verified: sender || undefined, policy_overrides: overrides });
      setResult(r);
      toast(r.decision_changed ? "Simulated decision changed" : "Simulated decision unchanged", { description: `${r.original.decision} → ${r.simulated.decision} (hypothetical)` });
    } catch (e) {
      toast.error("Simulation failed", { description: e instanceof Error ? e.message : String(e) });
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader index="06" eyebrow="Decision sensitivity lab"
        title={<>What would change<br /><span className="text-mute">the decision?</span></>}
        lead="Remove or add evidence, change sender verification or policy thresholds, then re-run the real decision engine. Removed text spans are also masked before the ML model re-scores the message. Results are hypothetical and never modify the audit record."
        actions={<DecisionPicker value={id} onChange={(v) => setParams({ d: v })} />} />

      {!id && <div className="panel"><EmptyState icon={FlaskConical} title="Choose a decision to experiment on" body="Pick any recorded decision above. Scenario A (credential phishing) is a good start: try removing the suspicious link and the credential request." /></div>}
      {id && decision.loading && <LoadingBlock rows={3} />}

      {d && (
        <div className="grid gap-6 xl:grid-cols-[1fr_1.15fr]">
          <motion.div variants={stagger} initial="hidden" animate="show" className="min-w-0 space-y-5">
            <Panel kicker="Original evidence · click to exclude" title={<span className="flex items-center gap-3">Evidence set <DecisionBadge decision={d.decision} /></span>} pad={false}>
              <ul className="divide-y divide-line-soft">
                {editable.map((e) => {
                  const off = excluded.has(e.id);
                  return (
                    <li key={e.id}>
                      <button onClick={() => { const n = new Set(excluded); if (off) n.delete(e.id); else n.add(e.id); setExcluded(n); }}
                        className={clsx("flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-raised/40", off && "opacity-50")}>
                        <span className={clsx("grid h-4 w-4 shrink-0 place-items-center rounded border", off ? "border-bad bg-bad/20" : "border-cyan bg-cyan/20")}>
                          {off ? <X size={10} className="text-bad" /> : <span className="h-1.5 w-1.5 rounded-sm bg-cyan" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className={clsx("flex items-center gap-2 text-sm", off && "line-through decoration-bad/70")}><Polarity polarity={e.polarity} small />{e.label}</div>
                          <div className="truncate font-mono text-[11px] text-faint">“{e.text_span}”</div>
                        </div>
                        <span className="num font-mono text-xs text-mute">{e.effective_weight > 0 ? "+" : ""}{e.effective_weight.toFixed(2)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Panel>

            <Panel kicker="Hypothetical additions" title="Add evidence">
              <div className="flex flex-wrap gap-1.5">
                {(catalog.data ?? []).map((c) => {
                  const on = added.includes(c.category);
                  return (
                    <button key={c.category} title={c.explanation} onClick={() => setAdded(on ? added.filter((x) => x !== c.category) : [...added, c.category])}
                      className={clsx("inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition",
                        on ? "border-violet/60 bg-violet/15 text-fg" : "border-line text-mute hover:border-[#33405a] hover:text-fg")}>
                      {on ? <X size={11} /> : <Plus size={11} />}<span className={c.polarity === "risk" ? "text-bad/90" : "text-ok/90"}>●</span>{c.label}
                    </button>
                  );
                })}
              </div>
            </Panel>

            <Panel kicker="Context & policy" title="Overrides">
              <div className="grid gap-5 sm:grid-cols-3">
                <div>
                  <label className="eyebrow mb-1.5 block" htmlFor="sv">Sender verification</label>
                  <select id="sv" className="input" value={sender} onChange={(e) => setSender(e.target.value)}>
                    <option value="">Keep original</option><option value="verified">Verified</option><option value="unverified">Unverified</option><option value="unknown">Unknown</option>
                  </select>
                </div>
                {policy && ([["Reject threshold", rejectT, setRejectT, policy.reject_threshold], ["Approve threshold", approveT, setApproveT, policy.approve_threshold]] as const).map(([label, v, set, def]) => (
                  <div key={label}>
                    <label className="eyebrow mb-1.5 flex justify-between"><span>{label}</span><span className="num text-fg">{(v ?? def).toFixed(2)}</span></label>
                    <input type="range" min={0.05} max={0.95} step={0.05} value={v ?? def} onChange={(e) => set(parseFloat(e.target.value))} className="mt-2 w-full accent-cyan" aria-label={label} />
                  </div>
                ))}
              </div>
            </Panel>

            <div className="flex items-center justify-between">
              <button className="btn-ghost" onClick={reset} disabled={!changes && !result}><RotateCcw size={14} />Reset</button>
              <button className="btn-primary" onClick={run} disabled={busy || !changes}><Play size={14} />{busy ? "Simulating…" : `Run simulation (${changes} change${changes === 1 ? "" : "s"})`}</button>
            </div>
          </motion.div>

          <div className="min-w-0 xl:sticky xl:top-6 xl:self-start">
            <AnimatePresence mode="wait">
              {!result ? (
                <motion.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="panel">
                  <EmptyState icon={FlaskConical} title="No simulation yet" body="Exclude or add evidence on the left, then run the simulation to compare the original and hypothetical decisions." />
                </motion.div>
              ) : (
                <motion.div key={result.simulation_id ?? "r"} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="panel overflow-hidden">
                  <div className="flex items-center gap-2 border-b border-violet/30 bg-violet/10 px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-violet">
                    <FlaskConical size={13} />Hypothetical simulation · original audit record unchanged {result.simulation_id && <span className="ml-auto text-faint">{result.simulation_id}</span>}
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 p-6">
                    <div>
                      <div className="eyebrow mb-2">Original · {result.original.decisive_check}</div>
                      <DecisionBadge decision={result.original.decision} size="lg" />
                      <div className="mt-2"><BoundaryBadge boundary={result.original.trust_boundary} /></div>
                    </div>
                    <ArrowRight className={result.decision_changed ? "text-cyan" : "text-faint"} />
                    <div>
                      <div className="eyebrow mb-2">Simulated · {result.simulated.decisive_check}</div>
                      <DecisionBadge decision={result.simulated.decision} size="lg" />
                      <div className="mt-2"><BoundaryBadge boundary={result.simulated.trust_boundary} /></div>
                    </div>
                  </div>
                  <div className={clsx("mx-6 mb-5 rounded-lg border px-4 py-3 text-sm", result.decision_changed ? "border-cyan/30 bg-cyan/[0.05] text-fg" : "border-line text-mute")}>
                    <strong className="font-medium">{result.decision_changed ? "The decision changed. " : "The decision held. "}</strong>{result.why}
                  </div>
                  <div className="px-6 pb-2">
                    <Delta label="Model probability (re-scored on masked text)" before={result.original.confidence.model_probability} after={result.simulated.confidence.model_probability} />
                    <Delta label="Rule-evidence score" before={result.original.confidence.rule_score} after={result.simulated.confidence.rule_score} />
                    <Delta label="Combined risk" before={result.original.confidence.combined_risk} after={result.simulated.confidence.combined_risk} />
                    <Delta label="Decision confidence" before={result.original.confidence.decision_confidence} after={result.simulated.confidence.decision_confidence} />
                    <Delta label="Completeness" before={result.original.confidence.completeness} after={result.simulated.confidence.completeness} />
                  </div>
                  <div className="border-t border-line-soft px-6 py-4">
                    <div className="eyebrow mb-2">Policy changes</div>
                    {result.policy_changes.length === 0 ? <p className="text-sm text-mute">No policy check changed state.</p> : (
                      <ul className="space-y-1.5 text-sm">
                        {result.policy_changes.map((p) => <li key={p.id} className="flex items-center gap-2"><span className="font-mono text-xs text-faint">{p.id}</span>{p.name}<span className="ml-auto font-mono text-xs text-mute">{p.before} → <span className="text-cyan">{p.after}</span></span></li>)}
                      </ul>
                    )}
                    <p className="mt-3 text-xs text-faint">Conflicts: {result.original.conflicts} → {result.simulated.conflicts}</p>
                  </div>
                  {result.modifications.model_rescored_on_text && (
                    <div className="border-t border-line-soft bg-deep/40 px-6 py-4">
                      <div className="eyebrow mb-1.5">Text the model re-scored</div>
                      <p className="font-mono text-xs leading-relaxed text-mute">{result.modifications.model_rescored_on_text}</p>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </div>
  );
}
