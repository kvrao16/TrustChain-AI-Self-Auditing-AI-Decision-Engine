import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { CircleCheck, CircleX, Dna, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  DecisionBadge, EmptyState, ErrorState, HighlightedMessage, KV, LoadingBlock, PageHeader, Polarity, SeverityBadge, StatusTag,
} from "../components/ui";
import { api } from "../lib/api";
import { num, titleCase, useApi, when } from "../lib/hooks";

function DnaStrand({ seed }: { seed: string }) {
  // A visual signature derived deterministically from the evidence fingerprint.
  const bars = seed.split("").map((ch) => parseInt(ch, 16));
  return (
    <div className="flex h-8 items-end gap-[3px]" aria-hidden>
      {bars.map((v, i) => <span key={i} className={clsx("w-1.5 rounded-sm", i % 2 ? "bg-violet/70" : "bg-cyan/80")} style={{ height: `${20 + v * 5}%` }} />)}
    </div>
  );
}

function Detail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const dna = useApi(() => api.evidenceDna(id), [id]);
  const [notes, setNotes] = useState("");
  const verify = async (status: "human_verified" | "human_rejected") => {
    try {
      await api.verifyEvidence(id, { status, notes });
      toast.success(status === "human_verified" ? "Evidence marked verified" : "Evidence marked rejected", { description: "Recorded in the audit chain. The original decision trace is preserved." });
      void dna.reload(); onChanged();
    } catch (e) { toast.error("Update failed", { description: String(e instanceof Error ? e.message : e) }); }
  };
  const x = dna.data;
  return (
    <motion.aside initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 300, damping: 32 }}
      className="panel sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto">
      <div className="flex items-start justify-between gap-3 border-b border-line-soft p-5">
        <div>
          <div className="eyebrow mb-1">Evidence DNA record</div>
          <div className="font-mono text-sm text-cyan">{id}</div>
        </div>
        <button onClick={onClose} className="rounded-md p-1 text-faint hover:bg-raised hover:text-fg" aria-label="Close"><X size={16} /></button>
      </div>
      {!x ? <div className="p-5"><LoadingBlock rows={3} /></div> : (
        <div className="space-y-5 p-5">
          <div>
            <div className="mb-2 flex items-center gap-2"><Polarity polarity={x.evidence.polarity} /><StatusTag status={x.evidence.verification_status} /></div>
            <h3 className="font-display text-lg font-medium">{x.evidence.label}</h3>
            <p className="mt-2 text-sm leading-relaxed text-mute">{x.evidence.explanation}</p>
            {x.trace_record.url_flags && x.trace_record.url_flags.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-bad/90">{x.trace_record.url_flags.map((f) => <li key={f}>• {f}</li>)}</ul>
            )}
          </div>
          <DnaStrand seed={x.evidence.fingerprint} />
          <dl>
            <KV k="Text span" v={<span className="font-mono text-xs">“{x.evidence.text_span}”</span>} />
            <KV k="Character span" v={x.evidence.span_start !== null ? `${x.evidence.span_start}–${x.evidence.span_end}` : "metadata / model"} mono />
            <KV k="Source" v={`${titleCase(x.evidence.source)} · ${x.evidence.source_detail}`} />
            <KV k="Extraction method" v={x.evidence.extraction_method} mono />
            <KV k="Evidence type" v={`${x.evidence.category} · topic ${x.evidence.topic}`} mono />
            <KV k="Weight → effective" v={`${num(x.evidence.weight)} → ${num(x.evidence.effective_weight)} (reliability ${num(x.evidence.reliability)})`} mono />
            <KV k="Fingerprint" v={x.evidence.fingerprint} mono />
            <KV k="Duplicate of" v={x.evidence.duplicate_of ?? "—"} mono />
            <KV k="Extracted" v={x.evidence.created_at ? when(x.evidence.created_at) : "—"} />
          </dl>
          <div>
            <div className="eyebrow mb-2">Original input · decision {x.decision.id}</div>
            <div className="rounded-lg border border-line-soft bg-deep/50 p-3">
              <HighlightedMessage text={x.original_input.text} evidence={[x.evidence]} activeId={x.evidence.id} />
            </div>
            <div className="mt-2 flex items-center gap-3"><DecisionBadge decision={x.decision.decision} /><Link className="text-xs text-cyan hover:underline" to={`/replay?d=${x.decision.id}`}>Open decision →</Link></div>
          </div>
          {x.conflicts.length > 0 && (
            <div>
              <div className="eyebrow mb-2">Involved in conflicts</div>
              {x.conflicts.map((c) => <div key={c.id} className="mb-2 rounded-lg border border-line-soft p-2.5 text-xs text-mute"><SeverityBadge severity={c.severity} /> <span className="ml-1">{c.explanation}</span></div>)}
            </div>
          )}
          <div>
            <div className="eyebrow mb-2">Associated decisions · same fingerprint</div>
            {x.same_fingerprint_elsewhere.length === 0 ? <p className="text-xs text-faint">This exact evidence has not appeared in other decisions.</p> : (
              <ul className="space-y-1">{x.same_fingerprint_elsewhere.map((r) => <li key={r.evidence_id} className="flex justify-between text-xs"><Link className="font-mono text-cyan hover:underline" to={`/replay?d=${r.decision_id}`}>{r.decision_id}</Link><span className="text-mute">{r.decision} · {when(r.created_at)}</span></li>)}</ul>
            )}
          </div>
          {x.evidence.source !== "model" && (
            <div className="border-t border-line-soft pt-4">
              <div className="eyebrow mb-2">Human verification</div>
              <textarea className="input mb-2" rows={2} placeholder="Verification notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-ghost text-xs" onClick={() => verify("human_verified")}><CircleCheck size={14} className="text-ok" />Verify</button>
                <button className="btn-ghost text-xs" onClick={() => verify("human_rejected")}><CircleX size={14} className="text-bad" />Reject</button>
              </div>
              {x.evidence.verification_notes && <p className="mt-2 text-xs text-mute">Note: {x.evidence.verification_notes}</p>}
            </div>
          )}
        </div>
      )}
    </motion.aside>
  );
}

export default function EvidenceDNA() {
  const [params] = useSearchParams();
  const decisionFilter = params.get("d");
  const [q, setQ] = useState("");
  const [polarity, setPolarity] = useState("");
  const [source, setSource] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const list = useApi(() => api.evidence("?limit=500"), []);
  const rows = useMemo(() => (list.data ?? []).filter((e) =>
    (!decisionFilter || e.decision_id === decisionFilter) && (!polarity || e.polarity === polarity) && (!source || e.source === source) &&
    (!q || `${e.id} ${e.label} ${e.text_span} ${e.category}`.toLowerCase().includes(q.toLowerCase()))), [list.data, q, polarity, source, decisionFilter]);

  return (
    <div>
      <PageHeader index="03" eyebrow="Evidence DNA explorer" title={<>Every claim has<br /><span className="text-mute">an origin.</span></>}
        lead="Each evidence item carries an identity, its exact text span, source, extraction method, polarity, verification status and fingerprint, so any decision can be traced back to the words that produced it." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-72"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input className="input pl-9" placeholder="Search ID, label, text…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select className="input w-40" value={polarity} onChange={(e) => setPolarity(e.target.value)} aria-label="Polarity"><option value="">All polarities</option><option value="risk">Risk</option><option value="legitimacy">Legitimacy</option></select>
        <select className="input w-44" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source"><option value="">All sources</option><option value="message_body">Message body</option><option value="sender_metadata">Sender metadata</option><option value="model">ML model</option></select>
        {decisionFilter && <Link to="/evidence" className="rounded-full border border-cyan/40 bg-cyan/10 px-3 py-1 font-mono text-xs text-fg">decision {decisionFilter} ✕</Link>}
        <span className="ml-auto font-mono text-xs text-faint">{rows.length} record(s)</span>
      </div>

      {list.error && <ErrorState message={list.error} onRetry={list.reload} />}
      <div className={clsx("grid gap-6", selected && "xl:grid-cols-[1fr_440px]")}>
        <div className="panel overflow-hidden">
          {list.loading ? <div className="p-5"><LoadingBlock rows={5} /></div> : rows.length === 0 ? (
            <EmptyState icon={Dna} title="No evidence records" body="Evidence is created when a message is analyzed. Run a scenario in the Analyzer." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="table-head"><th className="px-4 py-3">Evidence ID</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Span</th><th className="px-4 py-3">Source</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Eff. weight</th><th className="px-4 py-3">Decision</th></tr></thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id} onClick={() => setSelected(e.id)} className={clsx("table-row cursor-pointer", selected === e.id && "bg-cyan/[0.05]", e.duplicate_of && "opacity-60")}>
                      <td className="px-4 py-2.5 font-mono text-xs text-cyan">{e.id}</td>
                      <td className="px-4 py-2.5"><div className="flex items-center gap-2"><Polarity polarity={e.polarity} small /></div><div className="mt-0.5 text-[13px] text-fg">{e.label}</div></td>
                      <td className="max-w-[260px] truncate px-4 py-2.5 font-mono text-xs text-mute">“{e.text_span}”</td>
                      <td className="px-4 py-2.5 text-xs text-mute">{titleCase(e.source)}<div className="font-mono text-[10px] text-faint">{e.extraction_method}</div></td>
                      <td className="px-4 py-2.5"><StatusTag status={e.verification_status} /></td>
                      <td className={clsx("num px-4 py-2.5 text-right font-mono text-xs", e.effective_weight > 0 ? "text-bad" : e.effective_weight < 0 ? "text-ok" : "text-faint")}>{e.effective_weight.toFixed(2)}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-faint">{e.decision_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <AnimatePresence>{selected && <Detail key={selected} id={selected} onClose={() => setSelected(null)} onChanged={list.reload} />}</AnimatePresence>
      </div>
    </div>
  );
}
