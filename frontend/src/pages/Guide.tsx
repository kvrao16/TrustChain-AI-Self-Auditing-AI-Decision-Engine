import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { PageHeader, Panel } from "../components/ui";
import { api } from "../lib/api";

/** Plain-language "Start here" page: what the problem is, how TrustChain answers it, where to look. */

const REQUIREMENTS: { need: string; simple: string; where: string; to: string }[] = [
  { need: "Make a decision", simple: "Read a message and say APPROVE (safe), REJECT (scam) or ESCALATE (ask a human).", where: "Message Analyzer", to: "/analyze" },
  { need: "Show the evidence it used", simple: "Every clue (a suspicious link, an OTP request, urgent wording…) is listed with the exact words it came from.", where: "Evidence DNA", to: "/evidence" },
  { need: "Track where evidence came from (provenance)", simple: "Each clue records its source: message text, sender metadata or the ML model, and how it was checked.", where: "Evidence Graph", to: "/graph" },
  { need: "Detect conflicting signals", simple: "If clues disagree (e.g. trusted sender but asks for your OTP), it is flagged instead of hidden.", where: "Conflict Center", to: "/conflicts" },
  { need: "Give a confidence level", simple: "Separate numbers for model probability, evidence strength, completeness and final confidence.", where: "Decision report (Analyzer)", to: "/analyze" },
  { need: "Point out missing information", simple: "It lists what it could not check (e.g. no sender info) and refuses to decide when too much is missing.", where: "Trust Boundary", to: "/boundary" },
  { need: "Produce a machine-readable trace", simple: "The full decision is saved as JSON you can download, plus a tamper-evident audit log.", where: "Decision Replay", to: "/replay" },
  { need: "Compare prediction with real outcome", simple: "After the truth is known, you record it; the system says whether it was right and which part caused any error.", where: "Decision Replay", to: "/replay" },
  { need: "Update future confidence", simple: "Recorded outcomes update how much each kind of evidence and the model are trusted next time.", where: "Decision Health", to: "/health" },
];

const COMPONENTS: [string, string][] = [
  ["Decision engine", "ML model + rules + policy checks P1–P6 produce the decision."],
  ["Evidence graph", "Message → evidence → conflicts → policy → decision, drawn as a graph."],
  ["Confidence mechanism", "Combines model probability, evidence quality and completeness; conflicts lower it."],
  ["Audit trail", "Every action is a SHA-256 hash-chained event; editing an old record breaks the chain."],
  ["Outcome feedback", "Record the real answer; reliability scores (Beta counts) update."],
  ["Error attribution", "When a decision was wrong, it names the part to blame: model, a rule, missing data or policy."],
];

const GLOSSARY: [string, string][] = [
  ["Evidence", "A single clue found in the message, like a shortened link or the word \"OTP\"."],
  ["Provenance", "Where a clue came from and how it was checked."],
  ["Conflict", "Two clues that point in opposite directions."],
  ["Confidence", "How sure the system is about its own decision (0–100%)."],
  ["Completeness", "How much of the information it would like to have is actually available."],
  ["Trust boundary", "The line between \"safe to decide automatically\" and \"a human must look\"."],
  ["Escalate", "Hand the case to a human reviewer instead of guessing."],
  ["Coverage", "Share of messages the system decides on its own."],
  ["TF-IDF + Logistic Regression", "A simple, fast ML model that scores words; its reasoning can be shown exactly."],
  ["Hash chain", "Each log entry includes a fingerprint of the previous one, so silent edits are detectable."],
];

export default function Guide() {
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try {
      const r = await api.loadDemo();
      toast.success(`${r.created.length} demo decisions created`, { description: "Open Overview or Trust Boundary to see them." });
    } catch (e) { toast.error("Could not load demo data", { description: String(e instanceof Error ? e.message : e) }); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader index="00" eyebrow="Start here" title={<>What is TrustChain,<br /><span className="text-mute">in simple words?</span></>}
        lead="An AI that checks banking messages for scams, and also explains itself, admits when it is unsure, and learns from its mistakes." />

      <div className="space-y-6">
        <Panel kicker="The problem" title="Why a self-auditing AI?">
          <div className="space-y-3 text-[15px] leading-relaxed text-mute">
            <p>Normal AI systems give an answer but not the <span className="text-fg">reason</span>. If an AI blocks a bank message as fraud, nobody can check why, whether the clues disagreed, or whether it was just guessing.</p>
            <p>The hackathon problem (SNH-AI-05) asks for a decision engine that <span className="text-fg">audits itself</span>: shows its evidence, says how confident it is, says what it does not know, keeps a record, and improves its confidence after seeing real outcomes.</p>
            <p>TrustChain applies this to one concrete task: <span className="text-fg">is this SMS/email a banking scam?</span> All demo data is synthetic or public (UCI SMS Spam); the banks in examples are fictional.</p>
          </div>
        </Panel>

        <Panel kicker="Try it in 3 clicks" title="Quick tour">
          <ol className="space-y-3 text-sm text-mute">
            <li><span className="mr-2 font-mono text-cyan">1</span>
              <button className="btn-primary" onClick={load} disabled={busy}>{busy ? "Running…" : "Load the 4 demo scenarios"}</button>
              <span className="ml-3">creates four example decisions (scam, missing info, conflict, genuine).</span></li>
            <li><span className="mr-2 font-mono text-cyan">2</span>Open <Link className="text-cyan hover:underline" to="/boundary">Trust Boundary</Link> to see which ones the AI refused to decide alone, and why.</li>
            <li><span className="mr-2 font-mono text-cyan">3</span>Open <Link className="text-cyan hover:underline" to="/analyze">Message Analyzer</Link>, paste any message, and read the "In simple words" box at the top of the report.</li>
          </ol>
        </Panel>

        <Panel kicker="Requirement → feature" title="How each requirement is answered">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="table-head"><th className="py-2 pr-4">The problem asks for…</th><th className="py-2 pr-4">What TrustChain does</th><th className="py-2">Where to see it</th></tr></thead>
              <tbody>
                {REQUIREMENTS.map((r) => (
                  <tr key={r.need} className="table-row align-top">
                    <td className="py-3 pr-4 text-fg">{r.need}</td>
                    <td className="py-3 pr-4 text-mute">{r.simple}</td>
                    <td className="py-3"><Link to={r.to} className="inline-flex items-center gap-1 whitespace-nowrap text-cyan hover:underline">{r.where}<ArrowRight size={13} /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="grid gap-6 lg:grid-cols-2">
          <Panel kicker="Required components" title="The six building blocks">
            <dl className="space-y-3 text-sm">
              {COMPONENTS.map(([k, v]) => <div key={k}><dt className="text-fg">{k}</dt><dd className="text-mute">{v}</dd></div>)}
            </dl>
          </Panel>
          <Panel kicker="Glossary" title="Words used in this app">
            <dl className="space-y-3 text-sm">
              {GLOSSARY.map(([k, v]) => <div key={k}><dt className="text-fg">{k}</dt><dd className="text-mute">{v}</dd></div>)}
            </dl>
          </Panel>
        </div>

        <Panel kicker="Honesty" title="What TrustChain does not claim">
          <ul className="list-disc space-y-2 pl-5 text-sm text-mute">
            <li>It does not retrain the ML model from your feedback; it updates reliability scores that change future confidence.</li>
            <li>The audit log is tamper-<em>evident</em> (edits are detectable), not tamper-proof.</li>
            <li>Conflict detection uses rules and keywords, not full language understanding.</li>
            <li>All accuracy numbers come from a held-out test set and are shown on Decision Health exactly as measured.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
