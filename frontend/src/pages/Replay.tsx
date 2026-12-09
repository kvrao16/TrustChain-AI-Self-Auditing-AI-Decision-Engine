import clsx from "clsx";
import { CircleCheck, CircleX, Hash, Rewind } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import DecisionReport from "../components/DecisionReport";
import OutcomePanel from "../components/OutcomePanel";
import { DecisionPicker, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel } from "../components/ui";
import { api, type DecisionDetail } from "../lib/api";
import { titleCase, useApi, when } from "../lib/hooks";

export default function Replay() {
  const [params, setParams] = useSearchParams();
  const id = params.get("d");
  const replay = useApi(() => (id ? api.replay(id) : Promise.resolve(null)), [id]);
  const events = useApi(() => (id ? api.auditEvents(`?decision_id=${id}`) : Promise.resolve([])), [id]);
  const [detail, setDetail] = useState<DecisionDetail | null>(null);
  useEffect(() => setDetail(replay.data?.decision ?? null), [replay.data]);
  const r = replay.data?.reproduction;

  return (
    <div>
      <PageHeader index="07" eyebrow="Decision replay" title={<>Reopen any decision.<br /><span className="text-mute">Reproduce it exactly.</span></>}
        lead="Replay restores the original input, model version, policy configuration, learned-reliability snapshot and evidence, then re-executes the engine to check that the recorded decision is reproducible."
        actions={<DecisionPicker value={id} onChange={(v) => setParams({ d: v })} />} />

      {!id && <div className="panel"><EmptyState icon={Rewind} title="Select a historical decision" body="Choose any decision from the audit trail to replay its full trace." /></div>}
      {id && replay.loading && <LoadingBlock rows={4} />}
      {replay.error && <ErrorState message={replay.error} onRetry={replay.reload} />}

      {detail && r && (
        <div className="space-y-6">
          <section className={clsx("panel flex flex-wrap items-center gap-6 px-6 py-4", r.reproduced ? "border-ok/30" : "border-warn/40")}>
            <div className="flex items-center gap-3">
              {r.reproduced ? <CircleCheck className="text-ok" size={22} /> : <CircleX className="text-warn" size={22} />}
              <div>
                <div className="font-display text-base font-medium">{r.reproduced ? "Decision reproduced exactly" : "Replay differs from the record"}</div>
                <div className="text-xs text-mute">model artifact {r.model_artifact_match ? "matches" : "differs from"} the recorded SHA-256 {r.note && `· ${r.note}`}</div>
              </div>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              {Object.entries(r.fields).map(([k, f]) => (
                <span key={k} title={`stored: ${JSON.stringify(f.stored)} · replayed: ${JSON.stringify(f.replayed)}`}
                  className={clsx("rounded-md border px-2 py-1 font-mono text-[10.5px]", f.match ? "border-ok/25 text-ok" : "border-warn/40 text-warn")}>
                  {f.match ? "✓" : "≠"} {k.replace(/_/g, " ")}
                </span>
              ))}
            </div>
          </section>

          <DecisionReport d={detail} />

          <OutcomePanel d={detail} onChange={(d) => { setDetail(d); void events.reload(); }} />

          <Panel kicker="Tamper-evident audit log · SHA-256 hash chain" title="Event timeline">
            <ol className="relative space-y-4 border-l border-line pl-6">
              {(events.data ?? []).slice().reverse().map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[29px] top-1 h-2.5 w-2.5 rounded-full border-2 border-void bg-cyan" />
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-sm font-medium text-fg">{titleCase(e.event_type)}</span>
                    <span className="font-mono text-[11px] text-faint">{when(e.created_at)}</span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-mute">{Object.entries(e.payload).filter(([k]) => !k.includes("sha")).map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ")}</div>
                  <div className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-faint"><Hash size={10} />{e.hash.slice(0, 24)}… ← {e.prev_hash.slice(0, 12)}…</div>
                </li>
              ))}
            </ol>
          </Panel>

          <Panel kicker="Machine-readable trace" title={`Policy snapshot · ${detail.policy_version}`}>
            <pre className="max-h-72 overflow-auto rounded-lg bg-deep p-4 font-mono text-[11px] leading-relaxed text-mute">{JSON.stringify(detail.trace.policy.config, null, 2)}</pre>
          </Panel>
        </div>
      )}
    </div>
  );
}
