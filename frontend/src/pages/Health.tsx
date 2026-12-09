import clsx from "clsx";
import { Activity } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS, ChartTip, GRID, SERIES } from "../components/charts";
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Panel } from "../components/ui";
import { api, type BinaryMetrics, type SystemSlice } from "../lib/api";
import { num, pct, titleCase, useApi } from "../lib/hooks";

function Confusion({ m, pos = "Suspicious", neg = "Legitimate" }: { m: BinaryMetrics; pos?: string; neg?: string }) {
  const c = m.confusion_matrix;
  const total = Math.max(1, c.tp + c.fp + c.fn + c.tn);
  const cell = (v: number, label: string, good: boolean) => (
    <div className={clsx("relative rounded-lg border p-3", good ? "border-cyan/25" : "border-bad/25")} title={`${label}: ${v}`}>
      <div className="absolute inset-0 rounded-lg" style={{ background: good ? "#00afcf" : "#ff6b5e", opacity: 0.04 + (v / total) * 0.4 }} />
      <div className="relative font-mono text-[10px] uppercase tracking-wider text-faint">{label}</div>
      <div className="num relative font-display text-2xl font-semibold">{v}</div>
    </div>
  );
  return (
    <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 text-xs">
      <span /><span className="text-center text-faint">pred. {pos}</span><span className="text-center text-faint">pred. {neg}</span>
      <span className="text-right text-faint [writing-mode:vertical-rl] rotate-180">actual {pos}</span>{cell(c.tp, "true pos.", true)}{cell(c.fn, "false neg.", false)}
      <span className="text-right text-faint [writing-mode:vertical-rl] rotate-180">actual {neg}</span>{cell(c.fp, "false pos.", false)}{cell(c.tn, "true neg.", true)}
    </div>
  );
}

function MetricRow({ m }: { m: BinaryMetrics }) {
  const items: [string, number | null | undefined, boolean][] = [["Precision", m.precision, true], ["Recall", m.recall, true], ["F1", m.f1, true],
    ["FPR", m.false_positive_rate, false], ["FNR", m.false_negative_rate, false], ["Accuracy", m.accuracy, true]];
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-6">
      {items.map(([k, v]) => (
        <div key={k}><div className="eyebrow mb-1">{k}</div><div className="num font-display text-xl font-medium">{v === null || v === undefined ? "—" : v.toFixed(3)}</div></div>
      ))}
    </div>
  );
}

function SystemRow({ label, v }: { label: string; v: SystemSlice }) {
  return (
    <tr className="table-row num font-mono text-xs">
      <td className="py-2.5 pr-4 font-sans text-sm text-fg">{label}</td>
      <td className="pr-3 text-right">{v.n}</td>
      <td className="pr-3 text-right">{pct(v.model_alone_accuracy, 1)}</td>
      <td className="pr-3 text-right">{pct(v.coverage, 1)}</td>
      <td className="pr-3 text-right text-ok">{v.automated_accuracy === null ? "—" : pct(v.automated_accuracy, 1)}</td>
      <td className="pr-3 text-right">{v.escalated_to_human}</td>
      <td className="pr-3 text-right">{v.model_errors_caught_by_escalation} / {v.model_alone_errors}</td>
      <td className="pr-3 text-right">{v.false_rejects_legit_blocked}</td>
      <td className={clsx("text-right", v.false_approves_fraud_let_through > 0 && "text-warn")}>{v.false_approves_fraud_let_through}</td>
    </tr>
  );
}

export default function Health() {
  const m = useApi(() => api.metrics(), []);
  const x = m.data;
  const off = x?.offline_test;
  const calib = off?.calibration_curve.map((p) => ({ predicted: p.mean_predicted, observed: p.fraction_positive, ideal: p.mean_predicted })) ?? [];

  return (
    <div>
      <PageHeader index="09" eyebrow="Decision health monitor" title={<>Measured performance,<br /><span className="text-mute">never invented.</span></>}
        lead="Two separate sources: the held-out test set from training, and live metrics computed only from decisions with a human-verified outcome." />
      {m.error && <ErrorState message={m.error} onRetry={m.reload} />}
      {m.loading && <LoadingBlock rows={4} />}
      {x && (
        <div className="space-y-6">
          {x.system_evaluation && (() => {
            const se = x.system_evaluation;
            return (
              <Panel kicker={`Full pipeline · model v${se.model_version} · held-out test set`} title="System-level accuracy: model alone vs TrustChain">
                <p className="mb-4 text-sm leading-relaxed text-mute">
                  Every held-out test message was run through the whole engine (evidence, conflicts, confidence, policy) with no sender metadata.
                  TrustChain decides automatically when the evidence is strong enough and hands the rest to a human.
                  <span className="text-fg"> In simple words: when it decides on its own it is right {pct(se.overall.automated_accuracy, 1)} of the time, and it caught {se.overall.model_errors_caught_by_escalation} of the model's {se.overall.model_alone_errors} mistakes by asking a human instead.</span>
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="table-head">
                      <th className="py-2 pr-4">Test subset</th><th className="py-2 pr-3 text-right">n</th><th className="py-2 pr-3 text-right">Model alone acc.</th>
                      <th className="py-2 pr-3 text-right">Auto-decided</th><th className="py-2 pr-3 text-right">Acc. when auto</th><th className="py-2 pr-3 text-right">Sent to human</th>
                      <th className="py-2 pr-3 text-right">Model errors caught</th><th className="py-2 pr-3 text-right">Legit blocked</th><th className="py-2 text-right">Scam let through</th>
                    </tr></thead>
                    <tbody>
                      <SystemRow label="Overall" v={se.overall} />
                      <SystemRow label="Real UCI SMS only" v={se.real_uci_only} />
                      <SystemRow label="Synthetic, unseen templates" v={se.synthetic_heldout_only} />
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 grid gap-3 text-xs text-faint sm:grid-cols-2">
                  <p>Engine time per message: mean {num(se.latency_ms.mean)} ms · p50 {num(se.latency_ms.p50)} ms · p95 {num(se.latency_ms.p95)} ms (CPU only). {se.latency_ms.note}</p>
                  <p><span className="text-warn">Honest caveat:</span> the accuracy gain comes from <em>abstaining</em> on hard cases, not from a smarter model. On the cases it does decide automatically, the model alone would be equally accurate. The {se.overall.false_approves_fraud_let_through} scams let through are UCI spam messages that read like ordinary chat.</p>
                </div>
              </Panel>
            );
          })()}

          <Panel kicker={`${x.verified_outcomes} verified outcome(s)`} title="Live performance on verified outcomes">
            {x.verified_outcomes === 0 ? (
              <EmptyState icon={Activity} title="No verified outcomes yet" body="Record outcomes in Decision Replay. Metrics appear here only once real labels exist." />
            ) : (
              <div className="space-y-6">
                <p className="text-xs text-warn/90">{x.note}</p>
                <div className="grid gap-8 lg:grid-cols-2">
                  <div>
                    <div className="eyebrow mb-3">ML model (threshold 0.5) · n={x.model_on_verified.n}</div>
                    <MetricRow m={x.model_on_verified} />
                    <div className="mt-5"><Confusion m={x.model_on_verified} /></div>
                  </div>
                  <div>
                    <div className="eyebrow mb-3">Automatic decisions (REJECT vs APPROVE) · n={x.automated_decisions_on_verified.n}</div>
                    <MetricRow m={x.automated_decisions_on_verified} />
                    <div className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                      <div><div className="eyebrow mb-1">Coverage</div><div className="num font-display text-xl">{pct(x.coverage)}</div></div>
                      <div><div className="eyebrow mb-1">Abstentions</div><div className="num font-display text-xl">{x.abstentions}</div></div>
                      <div><div className="eyebrow mb-1">Conf. when right</div><div className="num font-display text-xl">{num(x.confidence_when_correct)}</div></div>
                      <div><div className="eyebrow mb-1">Conf. when wrong</div><div className="num font-display text-xl">{num(x.confidence_when_incorrect)}</div></div>
                    </div>
                    <p className="mt-3 text-xs text-faint">Brier score (model, verified): {num(x.brier_score, 4)}</p>
                  </div>
                </div>
                {x.history.length > 1 && (
                  <div>
                    <div className="eyebrow mb-2">Cumulative accuracy as outcomes arrive</div>
                    <div className="h-56">
                      <ResponsiveContainer>
                        <LineChart data={x.history} margin={{ left: -16, right: 8, top: 8 }}>
                          <CartesianGrid {...GRID} />
                          <XAxis dataKey="index" {...AXIS} />
                          <YAxis {...AXIS} domain={[0, 1]} tickFormatter={(v: number) => `${v * 100}%`} />
                          <Tooltip content={<ChartTip fmt={(v) => pct(v, 1)} />} />
                          <Legend wrapperStyle={{ fontSize: 12, color: "#8d99b3" }} />
                          <Line dataKey="model_accuracy" name="Model accuracy" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4 }} />
                          <Line dataKey="automated_accuracy" name="Automatic-decision accuracy" stroke={SERIES[1]} strokeWidth={2} dot={{ r: 4 }} connectNulls />
                          <Line dataKey="coverage" name="Coverage" stroke={SERIES[2]} strokeWidth={2} strokeDasharray="5 4" dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel kicker="Outcome learning · Beta posteriors" title="Learned reliability (feeds future confidence)">
            <p className="mb-4 text-sm text-mute">{x.learned_reliability.method} Each verified outcome adds a success or failure for the model and for every evidence category that contributed. Model weights are not retrained.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="table-head"><th className="py-2 pr-4">Component</th><th className="py-2 pr-4">α / β</th><th className="py-2 pr-4">Observations</th><th className="w-1/2 py-2">Reliability</th></tr></thead>
                <tbody>
                  {[["ML model", x.learned_reliability.model] as const, ...Object.entries(x.learned_reliability.categories).map(([k, v]) => [titleCase(k), v] as const)].map(([k, v]) => (
                    <tr key={k} className="table-row">
                      <td className="py-2.5 pr-4 text-fg">{k}</td>
                      <td className="num py-2.5 pr-4 font-mono text-xs text-mute">{v.alpha} / {v.beta}</td>
                      <td className="num py-2.5 pr-4 font-mono text-xs text-mute">{v.observations}</td>
                      <td className="py-2.5"><div className="flex items-center gap-3"><div className="h-1.5 flex-1 rounded-full bg-deep"><div className="h-full rounded-full bg-cyan" style={{ width: `${v.reliability * 100}%` }} /></div><span className="num w-12 font-mono text-xs">{v.reliability.toFixed(3)}</span></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {off && (
            <>
              <Panel kicker={`${off.model_name} v${off.model_version} · trained ${off.trained_at.slice(0, 10)}`} title="Offline evaluation · held-out test set">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="table-head"><th className="py-2 pr-4">Test subset</th><th className="py-2 pr-3 text-right">n</th><th className="py-2 pr-3 text-right">Precision</th><th className="py-2 pr-3 text-right">Recall</th><th className="py-2 pr-3 text-right">F1</th><th className="py-2 pr-3 text-right">FPR</th><th className="py-2 pr-3 text-right">FNR</th><th className="py-2 pr-3 text-right">ROC-AUC</th><th className="py-2 text-right">Brier</th></tr></thead>
                    <tbody>
                      {([["Overall", off.test_metrics.overall], ["Real UCI SMS only", off.test_metrics.real_uci_only], ["Synthetic, unseen templates", off.test_metrics.synthetic_heldout_templates_only]] as const).map(([k, v]) => (
                        <tr key={k} className="table-row num font-mono text-xs">
                          <td className="py-2.5 pr-4 font-sans text-sm text-fg">{k}</td><td className="pr-3 text-right">{v.n}</td><td className="pr-3 text-right">{num(v.precision, 3)}</td><td className="pr-3 text-right">{num(v.recall, 3)}</td>
                          <td className="pr-3 text-right">{num(v.f1, 3)}</td><td className={clsx("pr-3 text-right", (v.false_positive_rate ?? 0) > 0.1 && "text-bad")}>{num(v.false_positive_rate, 3)}</td><td className="pr-3 text-right">{num(v.false_negative_rate, 3)}</td><td className="pr-3 text-right">{num(v.roc_auc, 3)}</td><td className="text-right">{num(v.brier_score, 3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-mute">
                  <span className="text-warn">Known weakness:</span> on synthetic templates never seen in training, the model flags {pct(off.test_metrics.synthetic_heldout_templates_only.false_positive_rate)} of legitimate bank messages as suspicious.
                  This is why TrustChain never acts on the model alone: rule evidence, conflict detection and the trust boundary are designed to catch exactly these cases.
                </p>
                {(off.calibration_experiment || off.timing) && (
                  <div className="mt-4 grid gap-3 border-t border-line-soft pt-4 text-xs text-faint sm:grid-cols-2">
                    {off.calibration_experiment && <p><span className="text-mute">Calibration experiment:</span> {off.calibration_experiment.method} gave test Brier {num(off.calibration_experiment.test_brier_platt, 4)} vs raw {num(off.calibration_experiment.test_brier_raw, 4)}, so it was {off.calibration_experiment.adopted ? "adopted" : "not adopted (raw probabilities kept)"}.</p>}
                    {off.timing && <p><span className="text-mute">Training cost:</span> model fit {num(off.timing.model_fit_seconds)} s · inference {num(off.timing.model_inference_ms_per_message, 3)} ms/message · {off.timing.hardware}.</p>}
                  </div>
                )}
              </Panel>

              <div className="grid gap-6 lg:grid-cols-2">
                <Panel kicker="Overall test set" title="Confusion matrix">
                  <Confusion m={off.test_metrics.overall} />
                </Panel>
                <Panel kicker={off.probability_calibration} title="Calibration (reliability diagram)">
                  <div className="h-64">
                    <ResponsiveContainer>
                      <LineChart data={calib} margin={{ left: -16, right: 8, top: 8 }}>
                        <CartesianGrid {...GRID} />
                        <XAxis dataKey="predicted" type="number" domain={[0, 1]} {...AXIS} tickFormatter={(v: number) => v.toFixed(1)} />
                        <YAxis {...AXIS} domain={[0, 1]} tickFormatter={(v: number) => v.toFixed(1)} />
                        <Tooltip content={<ChartTip fmt={(v) => v.toFixed(3)} />} />
                        <Legend wrapperStyle={{ fontSize: 12, color: "#8d99b3" }} />
                        <Line dataKey="ideal" name="Perfect calibration" stroke="#5c6781" strokeDasharray="4 4" dot={false} />
                        <Line dataKey="observed" name="Observed suspicious rate" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
