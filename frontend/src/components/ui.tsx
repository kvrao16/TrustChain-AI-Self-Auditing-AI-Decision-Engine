import clsx from "clsx";
import { motion } from "motion/react";
import { CircleCheck, CircleQuestionMark, CircleX, ShieldEllipsis, TriangleExclamationPoint, UserCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Boundary, DecisionSummary, EvidenceItem } from "../lib/api";
import { api } from "../lib/api";
import { useApi, when } from "../lib/hooks";

export const fadeUp = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const } },
};
export const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.05 } } };

export function PageHeader({ index, eyebrow, title, lead, actions }: { index: string; eyebrow: string; title: ReactNode; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-6 border-b border-line-soft pb-6">
      <div className="max-w-3xl">
        <div className="eyebrow mb-3 flex items-center gap-3">
          <span className="text-cyan">{index}</span>
          <span className="h-px w-8 bg-line" />
          <span>{eyebrow}</span>
        </div>
        <h1 className="font-display text-[34px] font-semibold leading-[1.05] tracking-[-0.02em] text-fg">{title}</h1>
        {lead && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-mute">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Panel({ title, kicker, children, className, actions, pad = true }: { title?: ReactNode; kicker?: string; children: ReactNode; className?: string; actions?: ReactNode; pad?: boolean }) {
  return (
    <motion.section variants={fadeUp} className={clsx("panel", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5">
          <div>
            {kicker && <div className="eyebrow mb-0.5">{kicker}</div>}
            {title && <h2 className="font-display text-[15px] font-medium tracking-tight text-fg">{title}</h2>}
          </div>
          {actions}
        </div>
      )}
      <div className={clsx(pad && "p-5")}>{children}</div>
    </motion.section>
  );
}

const DECISION_STYLE = {
  APPROVE: { cls: "text-ok border-ok/30 bg-ok/10", icon: CircleCheck, text: "Approve" },
  REJECT: { cls: "text-bad border-bad/30 bg-bad/10", icon: CircleX, text: "Reject" },
  ESCALATE: { cls: "text-warn border-warn/30 bg-warn/10", icon: TriangleExclamationPoint, text: "Escalate" },
} as const;

export function DecisionBadge({ decision, size = "sm" }: { decision: string; size?: "sm" | "lg" }) {
  const s = DECISION_STYLE[decision as keyof typeof DECISION_STYLE] ?? DECISION_STYLE.ESCALATE;
  const Icon = s.icon;
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-md border font-mono font-semibold uppercase tracking-wider", s.cls,
      size === "lg" ? "px-3 py-1.5 text-sm" : "px-2 py-0.5 text-[10.5px]")}>
      <Icon size={size === "lg" ? 16 : 12} strokeWidth={2.2} />{s.text}
    </span>
  );
}

const BOUNDARY_STYLE: Record<Boundary, { cls: string; icon: typeof UserCheck; text: string }> = {
  DECISION_AVAILABLE: { cls: "text-cyan", icon: ShieldEllipsis, text: "Decision available" },
  HUMAN_REVIEW_REQUIRED: { cls: "text-warn", icon: UserCheck, text: "Human review required" },
  INSUFFICIENT_EVIDENCE: { cls: "text-violet", icon: CircleQuestionMark, text: "Insufficient evidence" },
};

export function BoundaryBadge({ boundary }: { boundary: Boundary | string }) {
  const s = BOUNDARY_STYLE[boundary as Boundary] ?? BOUNDARY_STYLE.HUMAN_REVIEW_REQUIRED;
  const Icon = s.icon;
  return <span className={clsx("inline-flex items-center gap-1.5 text-xs font-medium", s.cls)}><Icon size={13} />{s.text}</span>;
}

export function SeverityBadge({ severity }: { severity: string }) {
  const cls = severity === "high" ? "text-bad bg-bad/10 border-bad/25" : severity === "medium" ? "text-warn bg-warn/10 border-warn/25" : "text-mute bg-raised border-line";
  return <span className={clsx("rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider", cls)}>{severity}</span>;
}

export function Polarity({ polarity, small }: { polarity: string; small?: boolean }) {
  const risk = polarity === "risk";
  return (
    <span className={clsx("inline-flex items-center gap-1.5 font-mono uppercase tracking-wider", small ? "text-[10px]" : "text-[11px]", risk ? "text-bad" : "text-ok")}>
      <span className={clsx("h-1.5 w-1.5 rounded-full", risk ? "bg-bad" : "bg-ok")} />{risk ? "risk" : "legitimacy"}
    </span>
  );
}

export function StatusTag({ status }: { status: string }) {
  const map: Record<string, string> = {
    machine_checked: "text-cyan border-cyan/25", unverified: "text-warn border-warn/25", human_verified: "text-ok border-ok/25",
    human_rejected: "text-bad border-bad/25", model_output: "text-violet border-violet/30", hypothetical: "text-violet border-violet/30",
  };
  return <span className={clsx("rounded border px-1.5 py-0.5 font-mono text-[10px] tracking-wide", map[status] ?? "text-mute border-line")}>{status.replace(/_/g, " ")}</span>;
}

export function Meter({ value, label, tone = "cyan", hint }: { value: number; label: string; tone?: "cyan" | "violet" | "bad" | "ok" | "warn"; hint?: string }) {
  const color = { cyan: "bg-cyan", violet: "bg-violet", bad: "bg-bad", ok: "bg-ok", warn: "bg-warn" }[tone];
  return (
    <div title={hint}>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-xs text-mute">{label}</span>
        <span className="num font-mono text-sm text-fg">{value.toFixed(2)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-deep">
        <motion.div className={clsx("h-full rounded-full", color)} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />
      </div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-lg bg-raised/70", className)} />;
}

export function LoadingBlock({ rows = 3 }: { rows?: number }) {
  return <div className="space-y-3">{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>;
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: typeof CircleCheck; title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl border border-line bg-deep text-faint"><Icon size={20} /></div>
      <h3 className="font-display text-base font-medium text-fg">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-mute">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="panel flex items-center justify-between gap-4 border-bad/30 px-5 py-4">
      <div className="flex items-center gap-3 text-sm text-bad"><TriangleExclamationPoint size={16} />{message}</div>
      {onRetry && <button className="btn-ghost" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function KV({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line-soft py-2 last:border-0">
      <dt className="shrink-0 text-xs text-mute">{k}</dt>
      <dd className={clsx("text-right text-sm text-fg", mono && "break-all font-mono text-xs")}>{v}</dd>
    </div>
  );
}

export function IdLink({ id, to }: { id: string; to: string }) {
  return <Link to={to} className="font-mono text-xs text-cyan/90 underline-offset-4 hover:text-cyan hover:underline">{id}</Link>;
}

/** Choose a historical decision; keeps selection in the URL (?d=...). */
export function DecisionPicker({ value, onChange, filter }: { value: string | null; onChange: (id: string) => void; filter?: (d: DecisionSummary) => boolean }) {
  const { data } = useApi(() => api.decisions("?limit=200"), []);
  const items = (data ?? []).filter(filter ?? (() => true));
  return (
    <select className="input max-w-md font-mono text-xs" value={value ?? ""} onChange={(e) => onChange(e.target.value)} aria-label="Select decision">
      <option value="" disabled>{items.length ? "Select a decision…" : "No decisions yet"}</option>
      {items.map((d) => (
        <option key={d.id} value={d.id}>{d.id} · {d.decision} · {when(d.created_at)} · {d.input_preview.slice(0, 48)}</option>
      ))}
    </select>
  );
}

/** Render the message with evidence spans highlighted (risk = coral, legitimacy = emerald). */
export function HighlightedMessage({ text, evidence, activeId, onSelect }: { text: string; evidence: EvidenceItem[]; activeId?: string | null; onSelect?: (id: string) => void }) {
  const spans = evidence
    .filter((e) => e.span_start !== null && e.span_end !== null && e.source === "message_body")
    .sort((a, b) => (a.span_start! - b.span_start!) || (b.span_end! - a.span_end!));
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const e of spans) {
    if (e.span_start! < cursor) continue; // skip overlapping spans, keep the outermost
    if (e.span_start! > cursor) parts.push(text.slice(cursor, e.span_start!));
    const risk = e.polarity === "risk";
    parts.push(
      <mark key={e.id} onClick={() => onSelect?.(e.id)} title={`${e.label} (${e.id})`}
        className={clsx("cursor-pointer rounded-[3px] px-0.5 text-fg transition",
          risk ? "bg-bad/15 decoration-bad/70" : "bg-ok/15 decoration-ok/70", "underline decoration-2 underline-offset-4",
          activeId === e.id && (risk ? "bg-bad/35" : "bg-ok/35"))}>
        {text.slice(e.span_start!, e.span_end!)}
      </mark>,
    );
    cursor = e.span_end!;
  }
  parts.push(text.slice(cursor));
  return <p className="whitespace-pre-wrap text-[15px] leading-8 text-fg/90">{parts}</p>;
}
