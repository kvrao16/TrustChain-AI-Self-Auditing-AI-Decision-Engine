import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { ScanSearch, Send, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import DecisionReport from "../components/DecisionReport";
import { EmptyState, PageHeader, Skeleton } from "../components/ui";
import { api, type DecisionDetail, type Scenario } from "../lib/api";
import { useApi } from "../lib/hooks";

const STEPS = ["Extracting evidence", "Running TF-IDF model", "Detecting conflicts", "Scoring confidence", "Evaluating policy", "Writing audit trace"];

export default function Analyzer() {
  const scenarios = useApi(() => api.scenarios(), []);
  const [text, setText] = useState("");
  const [sender, setSender] = useState("");
  const [channel, setChannel] = useState("");
  const [verified, setVerified] = useState("unknown");
  const [scenario, setScenario] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<DecisionDetail | null>(null);

  const load = (s: Scenario) => {
    setText(s.text);
    setSender(s.metadata.sender ?? "");
    setChannel(s.metadata.channel ?? "");
    setVerified(s.metadata.sender_verified ?? "unknown");
    setScenario(s.title);
  };

  const run = async () => {
    setBusy(true);
    setStep(0);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 120);
    try {
      const d = await api.analyze({ text, sender: sender || undefined, channel: channel || undefined, sender_verified: verified, scenario: scenario ?? undefined });
      setResult(d);
      toast.success(`Decision ${d.id} recorded`, { description: `${d.decision} · ${d.trust_boundary.replace(/_/g, " ").toLowerCase()}` });
    } catch (e) {
      toast.error("Analysis failed", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      clearInterval(timer);
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader index="02" eyebrow="AI message analyzer" title={<>Submit a message.<br /><span className="text-mute">Get a decision you can audit.</span></>}
        lead="Every analysis runs the full chain: evidence extraction, ML inference, conflict detection, confidence scoring, policy evaluation. Each run is stored as a replayable audit trace." />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="panel p-5">
          <label htmlFor="msg" className="eyebrow mb-2 block">Message text</label>
          <textarea id="msg" value={text} onChange={(e) => { setText(e.target.value); setScenario(null); }} rows={6} maxLength={5000}
            placeholder="Paste a suspicious SMS, email or chat message…" className="input resize-y font-[450] leading-relaxed" />
          <div className="mt-1 text-right font-mono text-[10px] text-faint">{text.length} / 5000</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="sender" className="eyebrow mb-1.5 block">Sender</label>
              <input id="sender" className="input" value={sender} onChange={(e) => setSender(e.target.value)} placeholder="e.g. alerts@bank.example" maxLength={200} />
            </div>
            <div>
              <label htmlFor="channel" className="eyebrow mb-1.5 block">Channel</label>
              <select id="channel" className="input" value={channel} onChange={(e) => setChannel(e.target.value)}>
                <option value="">Not specified</option><option value="sms">SMS</option><option value="email">Email</option><option value="chat">Chat</option><option value="other">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="verified" className="eyebrow mb-1.5 block">Sender verification</label>
              <select id="verified" className="input" value={verified} onChange={(e) => setVerified(e.target.value)}>
                <option value="unknown">Unknown</option><option value="verified">Verified</option><option value="unverified">Unverified</option>
              </select>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between gap-4">
            <p className="text-xs text-faint">Decision support only. Do not paste real credentials or personal data.</p>
            <button className="btn-primary" disabled={busy || text.trim().length < 3} onClick={run}>
              <Send size={15} />{busy ? "Analyzing…" : "Run analysis"}
            </button>
          </div>
        </div>

        <aside>
          <div className="eyebrow mb-3 flex items-center gap-2"><Sparkles size={12} className="text-violet" />Demonstration scenarios · synthetic</div>
          <div className="space-y-2">
            {(scenarios.data ?? []).map((s) => (
              <button key={s.key} onClick={() => load(s)}
                className={clsx("w-full rounded-xl border p-3.5 text-left transition", scenario === s.title ? "border-cyan/50 bg-cyan/[0.05]" : "border-line bg-surface/50 hover:border-[#33405a]")}>
                <div className="flex items-center gap-2.5">
                  <span className="grid h-6 w-6 place-items-center rounded-md bg-raised font-mono text-xs text-cyan">{s.key}</span>
                  <span className="text-sm font-medium text-fg">{s.title.replace(/^Scenario [A-D] - |^Extra - /, "")}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-mute">{s.summary}</p>
                <p className="mt-1 font-mono text-[10.5px] text-faint">expected → {s.expected}</p>
              </button>
            ))}
            {scenarios.loading && <><Skeleton className="h-24" /><Skeleton className="h-24" /></>}
          </div>
        </aside>
      </div>

      <div className="mt-8">
        <AnimatePresence mode="wait">
          {busy ? (
            <motion.div key="busy" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="panel p-6">
              <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2">
                {STEPS.map((s, i) => (
                  <span key={s} className={clsx("flex items-center gap-2 font-mono text-xs transition", i <= step ? "text-cyan" : "text-faint")}>
                    <span className={clsx("h-1.5 w-1.5 rounded-full", i < step ? "bg-cyan" : i === step ? "animate-pulse bg-cyan" : "bg-line")} />{s}
                  </span>
                ))}
              </div>
              <div className="grid gap-3 lg:grid-cols-2"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
            </motion.div>
          ) : result ? (
            <motion.div key={result.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}><DecisionReport d={result} /></motion.div>
          ) : (
            <motion.div key="empty" className="panel"><EmptyState icon={ScanSearch} title="No analysis yet" body="Load a demonstration scenario or paste a message, then run the analysis to generate an auditable decision report." /></motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
