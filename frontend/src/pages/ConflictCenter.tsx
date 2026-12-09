import clsx from "clsx";
import { motion } from "motion/react";
import { Radar, Split } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  DecisionPicker, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, Polarity, SeverityBadge, StatusTag, fadeUp, stagger,
} from "../components/ui";
import { api, type ConflictItem, type DecisionDetail, type EvidenceItem } from "../lib/api";
import { titleCase, useApi, when } from "../lib/hooks";

/** Radar view for one decision: supporting / contradicting / missing / duplicate / unverified. */
function RadarView({ d }: { d: DecisionDetail }) {
  const r = d.trace.radar;
  const byId = new Map(d.evidence.map((e) => [e.id, e]));
  const col = (title: string, ids: string[], tone: string, note: string) => (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between"><span className={clsx("text-sm font-medium", tone)}>{title}</span><span className="num font-mono text-xs text-faint">{ids.length}</span></div>
      <p className="mb-3 text-[11px] leading-snug text-faint">{note}</p>
      <ul className="space-y-1.5">
        {ids.map((id) => { const e = byId.get(id); return e ? (
          <li key={id} className="rounded-md border border-line-soft bg-deep/40 px-2.5 py-2" title={e.explanation}>
            <div className="truncate text-xs text-fg">{e.label}</div>
            <div className="truncate font-mono text-[10px] text-faint">{e.id} · {e.extraction_method}</div>
          </li>) : null; })}
        {ids.length === 0 && <li className="text-xs text-faint">none</li>}
      </ul>
    </div>
  );
  return (
    <Panel kicker={`radar · overall direction: ${r.direction}`} title="Evidence classification for this decision">
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-5">
        {col("Supporting", r.supporting, "text-cyan", `Agrees with the overall ${r.direction} direction.`)}
        {col("Contradicting", r.contradicting, "text-warn", "Points the other way: the reason for doubt.")}
        {col("Unverified", r.unverified, "text-violet", "User-supplied claims TrustChain could not confirm.")}
        {col("Duplicate", r.duplicate, "text-mute", "Repeated or near-identical; contributes zero weight.")}
        <div>
          <div className="mb-2 flex items-baseline justify-between"><span className="text-sm font-medium text-bad">Missing</span><span className="num font-mono text-xs text-faint">{r.missing.length}</span></div>
          <p className="mb-3 text-[11px] leading-snug text-faint">Information a careful analyst would want.</p>
          <ul className="space-y-1.5">{r.missing.map((m) => <li key={m.key} className="rounded-md border border-line-soft bg-deep/40 px-2.5 py-2 text-xs text-fg" title={m.why}>{m.label}</li>)}{r.missing.length === 0 && <li className="text-xs text-faint">none</li>}</ul>
        </div>
      </div>
      <p className="mt-5 border-t border-line-soft pt-3 text-[11px] text-faint">Classification uses transparent rules (named contradiction pairs, same-topic polarity clashes, model/rule gap, trigram similarity for duplicates). It is not general natural-language contradiction detection.</p>
    </Panel>
  );
}

function ConflictCard({ c, evidence, onResolved }: { c: ConflictItem & { decision?: { id: string; created_at: string } }; evidence: EvidenceItem[]; onResolved: () => void }) {
  const [resolution, setResolution] = useState("risk_confirmed");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const resolve = async () => {
    setBusy(true);
    try { await api.resolveConflict(c.id, { resolution, notes }); toast.success("Conflict resolved", { description: "Resolution and notes recorded in the audit chain." }); onResolved(); }
    catch (e) { toast.error("Could not resolve", { description: String(e instanceof Error ? e.message : e) }); }
    finally { setBusy(false); }
  };
  return (
    <motion.li variants={fadeUp} className="panel p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <SeverityBadge severity={c.severity} />
        <span className="text-sm font-medium text-fg">{titleCase(c.type)}</span>
        <span className="font-mono text-[11px] text-faint">{c.id} · {c.rule}</span>
        {c.decision && <Link to={`/replay?d=${c.decision.id}`} className="ml-auto font-mono text-[11px] text-cyan hover:underline">{c.decision.id}</Link>}
      </div>
      <p className="text-sm leading-relaxed text-mute">{c.explanation}</p>
      {evidence.length > 0 && (
        <div className="mt-4 grid gap-2 md:grid-cols-2">
          {evidence.map((e, i) => (
            <div key={e.id} className="relative rounded-lg border border-line-soft bg-deep/40 p-3">
              {i === 0 && evidence.length === 2 && <Split size={14} className="absolute -right-[13px] top-1/2 z-10 hidden -translate-y-1/2 rounded bg-surface text-warn md:block" />}
              <div className="mb-1 flex items-center gap-2"><Polarity polarity={e.polarity} small /><StatusTag status={e.verification_status} /></div>
              <div className="text-sm text-fg">{e.label}</div>
              <div className="mt-1 line-clamp-2 font-mono text-[11px] text-faint">“{e.text_span}”</div>
            </div>
          ))}
        </div>
      )}
      {c.status === "resolved" ? (
        <div className="mt-4 rounded-lg border border-ok/25 bg-ok/[0.05] px-3 py-2 text-xs text-mute">
          <span className="text-ok">Resolved · {titleCase(c.resolution ?? "")}</span> by {c.resolved_by} {c.resolved_at && `· ${when(c.resolved_at)}`}<div className="mt-1 text-fg/80">“{c.resolution_notes}”</div>
        </div>
      ) : (
        <div className="mt-4 grid gap-2 border-t border-line-soft pt-4 md:grid-cols-[220px_1fr_auto]">
          <select className="input" value={resolution} onChange={(e) => setResolution(e.target.value)} aria-label="Resolution">
            <option value="risk_confirmed">Risk evidence confirmed</option><option value="legitimacy_confirmed">Legitimacy evidence confirmed</option>
            <option value="false_alarm">False alarm</option><option value="needs_more_information">Needs more information</option>
          </select>
          <input className="input" placeholder="Resolution notes (required)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          <button className="btn-primary" disabled={busy || notes.trim().length < 3} onClick={resolve}>Resolve</button>
        </div>
      )}
    </motion.li>
  );
}

export default function ConflictCenter() {
  const [params, setParams] = useSearchParams();
  const id = params.get("d");
  const [status, setStatus] = useState<"open" | "resolved" | "">("open");
  const conflicts = useApi(() => api.conflicts(status), [status]);
  const decision = useApi(() => (id ? api.decision(id) : Promise.resolve(null)), [id]);
  const list = (conflicts.data ?? []).filter((c) => !id || c.decision.id === id);

  return (
    <div>
      <PageHeader index="05" eyebrow="Conflict center" title={<>Where the evidence<br /><span className="text-mute">disagrees with itself.</span></>}
        lead="Contradictions, model/rule disagreements, missing and unverified evidence, surfaced for human resolution with recorded notes."
        actions={<DecisionPicker value={id} onChange={(v) => setParams({ d: v })} />} />

      {decision.data && <div className="mb-6"><RadarView d={decision.data} /></div>}

      <div className="mb-4 flex items-center gap-1.5">
        {([["open", "Open"], ["resolved", "Resolved"], ["", "All"]] as const).map(([k, l]) => (
          <button key={l} onClick={() => setStatus(k)} className={clsx("rounded-full border px-3 py-1 text-xs transition", status === k ? "border-cyan/50 bg-cyan/10 text-fg" : "border-line text-mute hover:text-fg")}>{l}</button>
        ))}
        {id && <button onClick={() => setParams({})} className="ml-2 rounded-full border border-line px-3 py-1 font-mono text-xs text-mute">all decisions ✕</button>}
        <span className="ml-auto font-mono text-xs text-faint">{list.length} conflict(s)</span>
      </div>
      {conflicts.error && <ErrorState message={conflicts.error} onRetry={conflicts.reload} />}
      {conflicts.loading ? <LoadingBlock rows={3} /> : list.length === 0 ? (
        <div className="panel"><EmptyState icon={Radar} title="No conflicts in this view" body="Scenario C (verified sender asking for an OTP) produces several high-severity conflicts." /></div>
      ) : (
        <motion.ul variants={stagger} initial="hidden" animate="show" className="space-y-3">
          {list.map((c) => <ConflictCard key={c.id} c={c} evidence={c.evidence} onResolved={() => { void conflicts.reload(); }} />)}
        </motion.ul>
      )}
    </div>
  );
}
