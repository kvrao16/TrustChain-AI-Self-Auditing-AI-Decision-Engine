import clsx from "clsx";
import { Database, Lock, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState, KV, LoadingBlock, PageHeader, Panel } from "../components/ui";
import { api } from "../lib/api";
import { num, useApi, when } from "../lib/hooks";

const EDITABLE = ["reject_threshold", "approve_threshold", "min_confidence_auto", "min_completeness_approve", "insufficient_completeness", "disagreement_gap", "model_weight", "rule_weight"];

export default function Settings() {
  const info = useApi(() => api.model(), []);
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [chain, setChain] = useState<null | { valid: boolean; events_checked: number; note: string; head_hash?: string }>(null);
  useEffect(() => { if (info.data) setDraft({}); }, [info.data]);
  const x = info.data;
  const cfg = (x?.policy.config ?? {}) as Record<string, unknown>;
  const changed = Object.keys(draft).filter((k) => draft[k] !== cfg[k]);

  const save = async () => {
    try {
      const r = await api.updatePolicy(Object.fromEntries(changed.map((k) => [k, draft[k]])), note);
      toast.success(`Policy ${r.version} activated`, { description: "New decisions use it; past decisions keep their recorded snapshot." });
      setNote(""); void info.reload();
    } catch (e) { toast.error("Policy update rejected", { description: String(e instanceof Error ? e.message : e) }); }
  };

  return (
    <div>
      <PageHeader index="10" eyebrow="Model & settings" title={<>What is running,<br /><span className="text-mute">and under which rules.</span></>}
        lead="Model identity, dataset, evaluation summary, versioned decision policy and system configuration." />
      {info.error && <ErrorState message={info.error} onRetry={info.reload} />}
      {info.loading && <LoadingBlock rows={4} />}
      {x && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel kicker="Model" title={x.model.name}>
            <dl>
              <KV k="Version" v={x.model.version} mono />
              <KV k="Artifact SHA-256" v={x.model.sha256} mono />
              <KV k="Algorithm" v={x.offline_evaluation?.algorithm ?? "—"} />
              <KV k="Preprocessing" v={x.model.preprocessing} mono />
              <KV k="Vocabulary" v={`${x.model.vocabulary_size.toLocaleString()} n-grams`} />
              <KV k="Decision threshold" v={x.model.threshold} mono />
              <KV k="Selected C (5-fold CV F1)" v={x.offline_evaluation?.selected_C ?? "—"} mono />
              <KV k="Trained" v={when(x.model.trained_at)} />
              <KV k="Calibration" v={x.offline_evaluation?.probability_calibration ?? "—"} />
            </dl>
          </Panel>

          <Panel kicker="Dataset" title="Training data">
            {x.offline_evaluation && (
              <>
                <dl>
                  <KV k="Total messages" v={x.offline_evaluation.dataset.total.toLocaleString()} />
                  <KV k="Real · UCI SMS Spam Collection (CC BY 4.0)" v={x.offline_evaluation.dataset.real_uci_sms_spam.toLocaleString()} />
                  <KV k="Synthetic · fictional banking templates" v={x.offline_evaluation.dataset.synthetic_banking.toLocaleString()} />
                  <KV k="Train / test" v={`${x.offline_evaluation.dataset.train_size} / ${x.offline_evaluation.dataset.test_size}`} mono />
                  <KV k="Held-out templates" v={x.offline_evaluation.dataset.heldout_synthetic_templates.join(", ")} mono />
                  <KV k="Labels" v={x.offline_evaluation.dataset.label_meaning} />
                </dl>
                <div className="mt-4 grid grid-cols-2 gap-4 text-xs">
                  <div><div className="eyebrow mb-2 text-bad/80">Top suspicious features</div>{x.offline_evaluation.top_suspicious_features.slice(0, 8).map((f) => <div key={f.feature} className="flex justify-between font-mono text-mute"><span>{f.feature}</span><span>+{f.weight}</span></div>)}</div>
                  <div><div className="eyebrow mb-2 text-ok/80">Top legitimate features</div>{x.offline_evaluation.top_legitimate_features.slice(0, 8).map((f) => <div key={f.feature} className="flex justify-between font-mono text-mute"><span>{f.feature}</span><span>{f.weight}</span></div>)}</div>
                </div>
              </>
            )}
          </Panel>

          <Panel kicker={`active policy · ${x.policy.version}`} title="Decision policy" className="xl:col-span-2">
            <div className="grid gap-x-8 gap-y-5 md:grid-cols-2 lg:grid-cols-4">
              {EDITABLE.map((k) => {
                const v = draft[k] ?? (cfg[k] as number);
                return (
                  <div key={k}>
                    <label className="mb-1 flex justify-between text-xs"><span className="font-mono text-mute">{k}</span><span className={clsx("num font-mono", draft[k] !== undefined && draft[k] !== cfg[k] ? "text-cyan" : "text-fg")}>{num(v)}</span></label>
                    <input type="range" min={0} max={1} step={0.05} value={v} onChange={(e) => setDraft({ ...draft, [k]: parseFloat(e.target.value) })} className="w-full accent-cyan" aria-label={k} />
                    <p className="mt-1 text-[11px] leading-snug text-faint">{x.policy.schema[k]}</p>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 grid gap-4 border-t border-line-soft pt-5 md:grid-cols-3">
              <KV k="min_independent_risk_evidence" v={String(cfg.min_independent_risk_evidence)} mono />
              <KV k="high_risk_action" v={String(cfg.high_risk_action)} mono />
              <KV k="trusted_domains" v={(cfg.trusted_domains as string[]).join(", ")} mono />
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <input className="input max-w-sm" placeholder="Change note (recorded in audit log)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
              <button className="btn-primary" disabled={!changed.length} onClick={save}><Save size={14} />Activate new policy version ({changed.length} change{changed.length === 1 ? "" : "s"})</button>
              <span className="text-xs text-faint">Past decisions keep their recorded policy snapshot, so replay stays reproducible.</span>
            </div>
          </Panel>

          <Panel kicker="System" title="Configuration">
            <dl>
              <KV k="Application version" v={x.system.app_version} mono />
              <KV k="Database" v={<span className="flex items-center justify-end gap-1.5"><Database size={12} />{x.system.database}</span>} mono />
              <KV k="Decisions stored" v={x.system.decisions_stored} mono />
              <KV k="CORS origins" v={x.system.cors_origins.join(", ")} mono />
              <KV k="Max input length" v={`${x.system.max_input_chars} chars`} mono />
              <KV k="Outcomes used for learning" v={x.learned_reliability.outcomes_used} mono />
            </dl>
          </Panel>

          <Panel kicker="Audit integrity" title="Hash-chain verification">
            <p className="mb-4 text-sm text-mute">Every decision, review, outcome, simulation and policy change is appended to a SHA-256 hash chain. Verification recomputes every link.</p>
            <button className="btn-ghost" onClick={async () => setChain(await api.auditVerify())}><Lock size={14} />Verify audit chain</button>
            {chain && (
              <div className={clsx("mt-4 rounded-lg border p-3 text-sm", chain.valid ? "border-ok/30 text-ok" : "border-bad/30 text-bad")}>
                {chain.valid ? "Chain intact" : "Chain broken"} · {chain.events_checked} events checked
                {chain.head_hash && <div className="mt-1 break-all font-mono text-[10.5px] text-faint">head {chain.head_hash}</div>}
                <p className="mt-2 text-xs text-mute">{chain.note}</p>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
