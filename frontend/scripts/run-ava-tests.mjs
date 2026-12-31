#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const SUITES = [
  { id: "ava-persona", cmd: "npm run test:ava-persona" },
  { id: "ava-memory", cmd: "npm run test:ava-memory" },
  { id: "ava-session-digests", cmd: "npm run test:ava-session-digests" },
  { id: "ava-long-memory", cmd: "npm run test:ava-long-memory" },
  { id: "ava-context-retrieval", cmd: "npm run test:ava-context-retrieval" },
  { id: "ava-document-voice", cmd: "npm run test:ava-document-voice" },
  { id: "ava-intent", cmd: "npm run test:ava-intent" },
  { id: "ava-cot", cmd: "npm run test:ava-cot" },
  { id: "ava-grounded-trace", cmd: "npm run test:ava-grounded-trace" },
  { id: "ava-observability", cmd: "npm run test:ava-observability" },
  { id: "lecture-pipeline", cmd: "npm run test:lecture-pipeline" },
  { id: "document", cmd: "npm run test:document" },
  { id: "memory-pipeline", cmd: "npm run test:memory-pipeline" },
  { id: "voice", cmd: "npm run test:voice" },
  { id: "workflow", cmd: "npm run test:workflow" },
  { id: "turn-intent", cmd: "npm run test:turn-intent" },
  { id: "research-pipeline", cmd: "npm run test:research-pipeline" },
  { id: "e2e-memory", cmd: "npm run test:e2e-memory", notRunIf: () => !process.env.RUN_AVA_E2E },
];

const results = [];
let failed = 0;

for (const suite of SUITES) {
  if (suite.notRunIf?.()) {
    results.push({ case: suite.id, status: "NOT RUN", evidence: suite.notRunIf.toString().includes("E2E") ? "RUN_AVA_E2E unset" : "skipped" });
    continue;
  }
  const run = spawnSync(suite.cmd, {
    shell: true,
    cwd: root,
    encoding: "utf8",
    env: { ...process.env },
  });
  const status = run.status === 0 ? "PASS" : "FAIL";
  if (status === "FAIL") failed += 1;
  const evidence = (run.stderr || run.stdout || "").split("\n").filter(Boolean).slice(-2).join(" ").slice(0, 120);
  results.push({ case: suite.id, status, evidence: evidence || `exit ${run.status}` });
}

if (process.env.TEST_DATABASE_URL && !process.env.SKIP_AVA_PG) {
  const pg = spawnSync("node avaContextRetrieval.test.mjs", {
    shell: true,
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, TEST_DATABASE_URL: process.env.TEST_DATABASE_URL },
  });
  const pgRow = results.find((r) => r.case === "ava-context-retrieval");
  if (pg.status !== 0 && pgRow) pgRow.status = "FAIL";
} else {
  results.push({ case: "ava-context-retrieval-pg", status: "NOT RUN", evidence: "TEST_DATABASE_URL unset" });
}

console.log("\n| Suite | Status | Evidence |");
console.log("|-------|--------|----------|");
for (const row of results) {
  const esc = (s) => String(s).replace(/\|/g, "/");
  console.log(`| ${row.case} | ${row.status} | ${esc(row.evidence)} |`);
}
process.exit(failed ? 1 : 0);