import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity, BookOpen, ChevronRight, Dna, FlaskConical, LayoutDashboard, PanelLeft, Radar, Rewind, ScanSearch,
  Settings2, ShieldEllipsis, Waypoints,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { api } from "../lib/api";

const NAV = [
  { group: "Operate", items: [
    { to: "/guide", label: "Start here", icon: BookOpen },
    { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/analyze", label: "Message Analyzer", icon: ScanSearch },
  ] },
  { group: "Investigate", items: [
    { to: "/evidence", label: "Evidence DNA", icon: Dna },
    { to: "/graph", label: "Evidence Graph", icon: Waypoints },
    { to: "/conflicts", label: "Conflict Center", icon: Radar },
    { to: "/lab", label: "Sensitivity Lab", icon: FlaskConical },
    { to: "/replay", label: "Decision Replay", icon: Rewind },
  ] },
  { group: "Govern", items: [
    { to: "/boundary", label: "Trust Boundary", icon: ShieldEllipsis },
    { to: "/health", label: "Decision Health", icon: Activity },
    { to: "/settings", label: "Model & Settings", icon: Settings2 },
  ] },
];

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0D111B" stroke="#222B3D" />
      <path d="M9 11.5 16 7.5l7 4v9l-7 4-7-4v-9Z" stroke="#00D5FF" strokeWidth="1.6" strokeLinejoin="round" fill="none" />
      <path d="M16 7.5v8.5m0 0 7-4.5M16 16l-7-4.5M16 16v8.5" stroke="#8B5CF6" strokeWidth="1.2" strokeOpacity=".8" fill="none" />
      <circle cx="16" cy="16" r="2.2" fill="#00D5FF" />
    </svg>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const location = useLocation();

  useEffect(() => {
    const check = () => api.health().then(() => setOnline(true)).catch(() => setOnline(false));
    check();
    const t = setInterval(check, 15000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex min-h-screen">
      <motion.aside animate={{ width: collapsed ? 72 : 248 }} transition={{ type: "spring", stiffness: 320, damping: 34 }}
        className="sticky top-0 flex h-screen shrink-0 flex-col border-r border-line-soft bg-deep/80 backdrop-blur-md">
        <div className="flex h-16 items-center gap-3 border-b border-line-soft px-5">
          <Mark />
          <AnimatePresence>
            {!collapsed && (
              <motion.div initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -6 }} className="min-w-0">
                <div className="font-display text-[15px] font-semibold tracking-tight">TrustChain<span className="text-cyan"> AI</span></div>
                <div className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-faint">Decision accountability</div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5">
          {NAV.map((g) => (
            <div key={g.group} className="mb-6">
              {!collapsed && <div className="eyebrow mb-2 px-3">{g.group}</div>}
              <ul className="space-y-0.5">
                {g.items.map(({ to, label, icon: Icon, end }) => (
                  <li key={to}>
                    <NavLink to={to} end={end} title={collapsed ? label : undefined}
                      className={({ isActive }) => clsx("group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] transition",
                        isActive ? "text-fg" : "text-mute hover:bg-raised/60 hover:text-fg")}>
                      {({ isActive }) => (
                        <>
                          {isActive && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-lg border border-line bg-raised"
                            transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
                          {isActive && <motion.span layoutId="nav-bar" className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-cyan" />}
                          <Icon size={17} className={clsx("relative shrink-0", isActive && "text-cyan")} strokeWidth={1.8} />
                          {!collapsed && <span className="relative truncate">{label}</span>}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-line-soft p-3">
          <div className={clsx("mb-2 flex items-center gap-2 px-2 text-[11px]", collapsed && "justify-center")}>
            <span className={clsx("h-2 w-2 rounded-full", online === null ? "bg-faint" : online ? "bg-ok shadow-[0_0_8px] shadow-ok/60" : "bg-bad")} />
            {!collapsed && <span className="text-mute">{online === null ? "Connecting…" : online ? "Engine online" : "Backend offline"}</span>}
          </div>
          <button onClick={() => setCollapsed((c) => !c)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-faint hover:bg-raised/60 hover:text-mute"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <ChevronRight size={15} className="mx-auto" /> : <><PanelLeft size={15} />Collapse</>}
          </button>
        </div>
      </motion.aside>

      <main className="min-w-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }} className="mx-auto max-w-[1440px] px-8 py-9 lg:px-12">
            {children}
          </motion.div>
        </AnimatePresence>
        <footer className="mx-auto max-w-[1440px] px-8 pb-8 text-[11px] text-faint lg:px-12">
          TrustChain AI · SNH'26 SNH-AI-05 prototype · decision-support only, not a certified fraud-detection system · demo data is synthetic
        </footer>
      </main>
    </div>
  );
}
