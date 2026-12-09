import { MotionConfig } from "motion/react";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import Shell from "./components/Shell";
import { LoadingBlock } from "./components/ui";
import "./index.css";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Analyzer = lazy(() => import("./pages/Analyzer"));
const EvidenceDNA = lazy(() => import("./pages/EvidenceDNA"));
const EvidenceGraph = lazy(() => import("./pages/EvidenceGraph"));
const ConflictCenter = lazy(() => import("./pages/ConflictCenter"));
const SensitivityLab = lazy(() => import("./pages/SensitivityLab"));
const Replay = lazy(() => import("./pages/Replay"));
const TrustBoundary = lazy(() => import("./pages/TrustBoundary"));
const Health = lazy(() => import("./pages/Health"));
const Guide = lazy(() => import("./pages/Guide"));
const Settings = lazy(() => import("./pages/Settings"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Shell>
          <Suspense fallback={<LoadingBlock rows={4} />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/analyze" element={<Analyzer />} />
              <Route path="/evidence" element={<EvidenceDNA />} />
              <Route path="/graph" element={<EvidenceGraph />} />
              <Route path="/conflicts" element={<ConflictCenter />} />
              <Route path="/lab" element={<SensitivityLab />} />
              <Route path="/replay" element={<Replay />} />
              <Route path="/boundary" element={<TrustBoundary />} />
              <Route path="/health" element={<Health />} />
              <Route path="/guide" element={<Guide />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Dashboard />} />
            </Routes>
          </Suspense>
        </Shell>
      </BrowserRouter>
      <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: "#151B28", border: "1px solid #222B3D", color: "#E8EDF7" } }} />
    </MotionConfig>
  </StrictMode>,
);
