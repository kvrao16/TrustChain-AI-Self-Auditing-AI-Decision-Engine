import clsx from "clsx";
import { CircleCheck, CircleX, Scale } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, type DecisionDetail } from "../lib/api";
import { num, pct, titleCase } from "../lib/hooks";
import { Panel } from "./ui";

/** Outcome feedback (verified label) + human review, with error attribution. */
export default function OutcomePanel({ d, onChange }: { d: DecisionDetail; onChange: (d: DecisionDetail) => void }) {
  const [label, setLabel] = useState<"suspicious" | "legitimate">("suspicious");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<"APPROVE" | "REJECT">("REJECT");
  const [reviewNotes, setReviewNotes] = useState("");
  const o = d.outcome;
  const a = o?.error_attribution;

  const submitOutcome = async () => {
    setBusy(true);
    try {
      const next = await api.outcome(d.id, { actual_label: label, notes });
      onChange(next);
      const v = next.outcome?.error_attribution.verdict;
      toast.success("Verified outcome recorded", { description: `Verdict: ${v}. Reliability estimates updated.` });
    } catch (e) { toast.error("Could not record outcome", { description: String(e instanceof Error ? e.message : e) }); }
    finally { setBusy(false); }
  };
  const submitReview = async () => {
    setBusy(true);
    try { onChange(await api.review(d.id, { final_decision: review, notes: reviewNotes })); toast.success("Human review recorded"); }
    catch (e) { toast.error("Could not record review", { description: String(e instanceof Error ? e.message : e) }); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel kicker="Outcome feedback" title="Record the verified outcome">
        <p className="mb-4 text-sm text-mute">What did investigation confirm? This updates the evaluation records and the Beta reliability of the model and of each evidence category. Model weights are <em>not</em> retrained.</p>
        <div className="mb-3 grid grid-cols-2 gap-2">
          {(["suspicious", "legitimate"] as const).map((l) => (
            <button key={l} onClick={() => setLabel(l)} className={clsx("rounded-lg border px-3 py-2.5 text-sm transition",
              label === l ? (l === "suspicious" ? "border-bad/50 bg-bad/10 text-fg" : "border-ok/50 bg-ok/10 text-fg") : "border-line text-mute hover:text-fg")}>
              Actually {l}
            </button>
          ))}
        </div>
        <textarea className="input mb-3" rows={2} maxLength={2000} placeholder="Verification notes (e.g. customer confirmed bank never sent this)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <button className="btn-primary w-full" disabled={busy} onClick={submitOutcome}><Scale size={15} />{o ? "Update verified outcome" : "Record verified outcome"}</button>

        {o && a && (
          <div className="mt-5 border-t border-line-soft pt-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="eyebrow">Error attribution</span>
              <span className={clsx("rounded px-2 py-0.5 font-mono text-[11px] uppercase", a.verdict === "correct" ? "bg-ok/10 text-ok" : a.verdict === "incorrect" ? "bg-bad/10 text-bad" : "bg-warn/10 text-warn")}>{a.verdict}</span>
              <span className="ml-auto text-xs text-faint">actual: {o.actual_label}</span>
            </div>
            <ul className="mb-3 grid grid-cols-3 gap-2 text-xs">
              {([["ML model", a.model_correct], ["Rule evidence", a.rule_evidence_correct], ["Final decision", a.decision_correct]] as const).map(([k, v]) => (
                <li key={k} className="rounded-lg border border-line-soft p-2.5">
                  <div className="text-faint">{k}</div>
                  <div className={clsx("mt-1 flex items-center gap-1 font-medium", v === null ? "text-warn" : v ? "text-ok" : "text-bad")}>
                    {v === null ? "abstained / n.a." : v ? <><CircleCheck size={13} />correct</> : <><CircleX size={13} />wrong</>}
                  </div>
                </li>
              ))}
            </ul>
            <p className="text-xs text-mute">Primary cause: <span className="text-fg">{titleCase(a.primary_cause)}</span> · error share model {pct(a.error_share.model)} / rules {pct(a.error_share.rule_evidence)}</p>
            {a.misleading_evidence.length > 0 && <p className="mt-2 text-xs text-mute">Misleading evidence: {a.misleading_evidence.map((m) => m.label).join(", ")}</p>}
            <p className="mt-2 text-xs text-faint">{a.policy_note}</p>
            {a.reliability_change && (
              <div className="mt-3 rounded-lg bg-deep/60 p-3 font-mono text-[11px] text-mute">
                model reliability {num(a.reliability_change.model.before, 3)} → <span className="text-cyan">{num(a.reliability_change.model.after, 3)}</span>
                {Object.entries(a.reliability_change.categories).slice(0, 5).map(([c, v]) => <div key={c}>{c} {num(v.before, 3)} → <span className="text-cyan">{num(v.after, 3)}</span></div>)}
              </div>
            )}
          </div>
        )}
      </Panel>

      <Panel kicker="Human review" title={d.review_status === "reviewed" ? `Reviewed: ${d.human_decision}` : d.review_status === "pending" ? "Review pending" : "Review (optional)"}>
        <p className="mb-4 text-sm text-mute">{d.trust_boundary === "DECISION_AVAILABLE" ? "The system decided automatically. An analyst may still record a review." : "The Trust Boundary stopped automatic action. A human must make the final call."}</p>
        <div className="mb-3 grid grid-cols-2 gap-2">
          {(["REJECT", "APPROVE"] as const).map((r) => (
            <button key={r} onClick={() => setReview(r)} className={clsx("rounded-lg border px-3 py-2.5 text-sm transition", review === r ? "border-cyan/50 bg-cyan/10 text-fg" : "border-line text-mute hover:text-fg")}>{r === "REJECT" ? "Treat as fraudulent" : "Treat as legitimate"}</button>
          ))}
        </div>
        <textarea className="input mb-3" rows={2} maxLength={2000} placeholder="Reviewer notes" value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} />
        <button className="btn-ghost w-full" disabled={busy} onClick={submitReview}>Record human decision</button>
        {d.human_notes && <p className="mt-3 text-xs text-mute">Last note: “{d.human_notes}”</p>}
      </Panel>
    </div>
  );
}
