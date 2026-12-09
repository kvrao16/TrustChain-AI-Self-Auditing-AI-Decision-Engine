// End-to-end test of the full demonstration flow through the REAL UI + backend.
// Prerequisites: backend on :8000 and `npm run dev` on :5173.
// Run:  node e2e/demo-flow.mjs        (uses the locally installed Chrome)
// Saves screenshots to ../docs/screenshots and exits non-zero on any failure.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.E2E_BASE ?? "http://localhost:5173";
const OUT = new URL("../../docs/screenshots/", import.meta.url);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? "chrome", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });

let step = 0;
const results = [];
async function check(name, fn) {
  step += 1;
  try { await fn(); results.push(`PASS ${String(step).padStart(2, "0")} ${name}`); }
  catch (e) { results.push(`FAIL ${String(step).padStart(2, "0")} ${name}: ${e.message.split("\n")[0]}`); }
}
const shot = (name, full = false) => page.screenshot({ path: new URL(`${name}.png`, OUT).pathname.replace(/^\/([A-Z]:)/, "$1"), fullPage: full });
const expectText = async (text, timeout = 8000) => page.getByText(text, { exact: false }).first().waitFor({ timeout });
const decisionId = async () => (await page.locator("text=/Decision · DEC-/").first().innerText()).match(/DEC-[0-9]{6}-[A-F0-9]{6}/)[0];

const ids = {};
async function analyze(key, expected) {
  await page.goto(`${BASE}/analyze`);
  await page.getByRole("button", { name: new RegExp(`^${key}\\b`) }).click();
  await page.getByRole("button", { name: "Run analysis" }).click();
  await expectText("Decision · DEC-");
  ids[key] = await decisionId();
  const badge = await page.locator("section").filter({ hasText: "Decision · DEC-" }).first().innerText();
  if (!badge.toUpperCase().includes(expected)) throw new Error(`expected ${expected}, got: ${badge.slice(0, 120)}`);
}

await check("Dashboard loads (empty or populated)", async () => { await page.goto(BASE); await expectText("Why should we trust"); });
await check("Empty input is blocked", async () => {
  await page.goto(`${BASE}/analyze`);
  if (await page.getByRole("button", { name: "Run analysis" }).isEnabled()) throw new Error("button enabled for empty input");
});
await check("Scenario A → REJECT", async () => { await analyze("A", "REJECT"); await shot("02-analyzer-scenario-a", true); });
await check("Scenario B → ESCALATE / insufficient evidence", async () => { await analyze("B", "ESCALATE"); await expectText("Insufficient evidence"); await shot("03-analyzer-scenario-b"); });
await check("Scenario C → ESCALATE / human review + conflicts", async () => { await analyze("C", "ESCALATE"); await expectText("Human review required"); await shot("04-analyzer-scenario-c", true); });
await check("Scenario D → APPROVE", async () => { await analyze("D", "APPROVE"); });
await check("Plain-language summary shown in report", async () => { await expectText("In simple words"); });
await check("Model probability shown separately from decision confidence", async () => {
  await expectText("Model probability · P(suspicious)"); await page.getByText("Decision confidence", { exact: true }).first().waitFor({ timeout: 8000 });
});

await check("Evidence DNA explorer lists records + detail panel", async () => {
  await page.goto(`${BASE}/evidence?d=${ids.A}`);
  await page.locator("tbody tr").first().waitFor();
  await page.locator("tbody tr").filter({ hasText: "Suspicious link" }).first().click();
  await expectText("Evidence DNA record"); await expectText("url_parser_v1");
  await shot("05-evidence-dna");
});
await check("Evidence graph renders nodes and edges", async () => {
  await page.goto(`${BASE}/graph?d=${ids.C}`);
  await page.locator(".react-flow__node").first().waitFor({ timeout: 30000 });
  const n = await page.locator(".react-flow__node").count();
  const e = await page.locator(".react-flow__edge").count();
  if (n < 6 || e < 6) throw new Error(`only ${n} nodes / ${e} edges`);
  await page.locator(".react-flow__node").filter({ hasText: "conflict" }).first().click();
  await page.waitForTimeout(400);
  await shot("06-evidence-graph");
});
await check("Conflict radar + resolution with notes", async () => {
  await page.goto(`${BASE}/conflicts?d=${ids.C}`);
  await expectText("Evidence classification for this decision");
  await shot("07-conflict-center", true);
  await page.getByPlaceholder("Resolution notes (required)").first().fill("Bank confirms it never requests OTPs by SMS.");
  await page.getByRole("button", { name: "Resolve", exact: true }).first().click();
  await expectText("Conflict resolved");
});
await check("Sensitivity Lab: removing evidence changes the decision (hypothetical)", async () => {
  await page.goto(`${BASE}/lab?d=${ids.A}`);
  for (const label of ["Suspicious link", "Credential / secret requested", "Sender not verified"]) {
    await page.locator("li button").filter({ hasText: label }).first().click();
  }
  // Step 1: the decision should HOLD - threat + urgency are still two independent risk categories.
  await page.getByRole("button", { name: /Run simulation/ }).click();
  await expectText("Hypothetical simulation");
  await expectText("The decision held");
  // Step 2: also remove every threat item -> only urgency remains -> gate fails -> ESCALATE.
  const threats = page.locator("li button").filter({ hasText: "Threat of account action" });
  for (let i = 0, n = await threats.count(); i < n; i++) await threats.nth(i).click();
  await page.getByRole("button", { name: /Run simulation/ }).click();
  await expectText("The decision changed");
  await expectText("Text the model re-scored");
  const original = await page.getByRole("button", { name: "Run analysis" }).count(); // sanity: not on analyzer
  if (original) throw new Error("unexpected page");
  const rec = await (await fetch(`http://127.0.0.1:8000/api/decisions/${ids.A}`)).json();
  if (rec.decision !== "REJECT") throw new Error("simulation modified the stored decision!");
  await page.waitForTimeout(800);
  await shot("08-sensitivity-lab", true);
});
await check("Replay reproduces the recorded decision", async () => {
  await page.goto(`${BASE}/replay?d=${ids.A}`);
  await expectText("Decision reproduced exactly", 10000);
});
await check("Record verified outcome → error attribution", async () => {
  await page.getByRole("button", { name: "Actually suspicious" }).click();
  await page.getByPlaceholder(/Verification notes/).fill("Customer confirmed this was a phishing attempt.");
  await page.getByRole("button", { name: /Record verified outcome/ }).click();
  await expectText("Error attribution");
  await page.waitForTimeout(500);
  await shot("09-replay-outcome", true);
});
await check("Outcome for the approval is recorded and attributed", async () => {
  await page.goto(`${BASE}/replay?d=${ids.D}`);
  await expectText("Decision reproduced exactly", 10000);
  await page.getByRole("button", { name: "Actually legitimate" }).click();
  await page.getByRole("button", { name: /Record verified outcome/ }).click();
  await expectText("Error attribution");
});
await check("Trust boundary lists abstentions with reasons", async () => {
  await page.goto(`${BASE}/boundary`);
  await page.getByRole("button", { name: "All abstentions" }).click();
  await expectText("Why human intervention is required");
  await shot("10-trust-boundary");
});
await check("Decision health shows live + offline metrics", async () => {
  await page.goto(`${BASE}/health`);
  await expectText("Live performance on verified outcomes");
  await expectText("Offline evaluation");
  await expectText("Known weakness");
  await expectText("System-level accuracy");
  await page.waitForTimeout(2000); // let chart animations finish
  await shot("11-decision-health", true);
});
await check("Settings: model info + audit chain verifies", async () => {
  await page.goto(`${BASE}/settings`);
  await expectText("Artifact SHA-256");
  await page.getByRole("button", { name: "Verify audit chain" }).click();
  await expectText("Chain intact");
  await shot("12-settings", true);
});
await check("Dashboard populated with real stats + 3D core", async () => {
  await page.goto(BASE);
  await page.locator("canvas").first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(2500);
  await shot("01-dashboard");
});
await check("Start-here guide explains the problem", async () => {
  await page.goto(`${BASE}/guide`);
  await expectText("in simple words?");
  await expectText("How each requirement is answered");
  await shot("00-start-here-guide", true);
});
await check("No uncaught browser errors", async () => { if (errors.length) throw new Error(errors.slice(0, 3).join(" | ")); });

await browser.close();
console.log(results.join("\n"));
console.log(`\nDecisions created: ${JSON.stringify(ids)}`);
const failed = results.filter((r) => r.startsWith("FAIL")).length;
console.log(failed ? `\n${failed} FAILED` : "\nALL E2E CHECKS PASSED");
process.exit(failed ? 1 : 0);
