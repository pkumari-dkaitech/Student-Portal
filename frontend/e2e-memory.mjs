/**
 * HTTP smoke: chat → async pattern extract → memory-profile (no OpenAI required).
 * Run: node e2e-memory.mjs
 */
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.E2E_MEMORY_PORT) || 9877;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-memory-"));

const storeSeed = {
  users: {
    "memtest@local.dev": {
      user_id: "e2e-memory-user",
      profile_id: "e2e-memory-profile",
      email: "memtest@local.dev",
      password_hash: "$2a$12$unused",
      full_name: "Memory E2E",
      institution: "Test Med",
      course_year: "Year 2",
      interests: [],
      ava_memory: { enabled: true, activity_enabled: true, auto_extract: false },
      created_at: new Date().toISOString(),
    },
  },
  sessions: {
    e2ememorysessiontoken00000000000000000000000000000001: {
      user_id: "e2e-memory-user",
      created_at: new Date().toISOString(),
    },
  },
};

fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, "students.json"), JSON.stringify(storeSeed, null, 2));

const COOKIE = "sp_session=e2ememorysessiontoken00000000000000000000000000000001";

async function waitForServer(child, timeoutMs = 25000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(async () => {
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error("Server did not start in time"));
      }
      try {
        const res = await fetch(`${BASE}/api/student-portal/health`);
        if (res.ok) {
          clearInterval(timer);
          resolve();
        }
      } catch {
        // retry
      }
    }, 300);
    child.on("exit", (code) => {
      clearInterval(timer);
      reject(new Error(`Server exited with code ${code}`));
    });
  });
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      cookie: COOKIE,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json(), cacheControl: res.headers.get("cache-control") };
}

const server = spawn("node", ["server.mjs"], {
  cwd: __dirname,
  env: {
    ...process.env,
    PORT: String(PORT),
    STUDENT_DATA_DIR: dataDir,
    STUDENT_VOICE_ORCHESTRATOR: "0",
    OPENAI_API_KEY: "",
    LLM_API_KEY: "",
    AVA_AUTO_MEMORY_EXTRACTION: "",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

let failed = 0;
try {
  await waitForServer(server);
  console.log("  ✓ API listening");

  const chat = await api("/api/student/assistant/chat", {
    method: "POST",
    body: {
      message: "my target exams is neet pg",
      session_id: "e2e-memory-session",
      preserve_memory: true,
    },
  });
  if (chat.status !== 200 || !chat.data?.text) {
    console.error("  ✗ assistant/chat", chat.status, chat.data);
    failed += 1;
  } else {
    console.log("  ✓ assistant/chat replied (local/orchestrator-off path)");
  }

  await new Promise((r) => setTimeout(r, 600));

  const profile = await api("/api/student/assistant/memory-profile");
  if (profile.status !== 200) {
    console.error("  ✗ memory-profile status", profile.status);
    failed += 1;
  } else if ((profile.data?.total || 0) < 1) {
    console.error("  ✗ memory-profile total", profile.data?.total, profile.data);
    failed += 1;
  } else if (!/no-store/i.test(profile.cacheControl || "")) {
    console.error("  ✗ memory-profile Cache-Control", profile.cacheControl);
    failed += 1;
  } else {
    console.log(`  ✓ memory-profile total=${profile.data.total} (${profile.cacheControl})`);
  }

  const refreshed = await api("/api/student/assistant/memory-profile?t=2");
  const recs = await api("/api/student/assistant/recommendations?t=2");
  if (refreshed.status !== 200 || !Array.isArray(refreshed.data?.memories) || refreshed.data.total !== profile.data?.total) {
    console.error("  ✗ memory-profile refresh", refreshed.status, refreshed.data);
    failed += 1;
  } else if (recs.status !== 200 || !Array.isArray(recs.data?.recommendations) || !/no-store/i.test(recs.cacheControl || "")) {
    console.error("  ✗ recommendations refresh", recs.status, recs.cacheControl, recs.data);
    failed += 1;
  } else {
    console.log("  ✓ memory-profile refresh returns live uncached data");
  }

  const casualRecall = await api("/api/student/assistant/chat", {
    method: "POST",
    body: {
      message: "so what u rember about me",
      session_id: "e2e-memory-session",
      preserve_memory: true,
    },
  });
  if (casualRecall.status !== 200 || !/neet\s*[- ]?\s*pg|Here.s what I remember/i.test(String(casualRecall.data?.text || ""))) {
    console.error("  ✗ casual memory list", casualRecall.data?.text);
    failed += 1;
  } else {
    console.log("  ✓ casual “what you remember” phrasing");
  }

  const recall = await api("/api/student/assistant/chat", {
    method: "POST",
    body: {
      message: "What exam am I preparing for?",
      session_id: "e2e-memory-session",
      preserve_memory: true,
    },
  });
  if (recall.status !== 200 || !/neet\s*[- ]?\s*pg/i.test(String(recall.data?.text || ""))) {
    console.error("  ✗ memory recall reply", recall.data?.text);
    failed += 1;
  } else {
    console.log("  ✓ memory recall from saved goal");
  }
} catch (err) {
  console.error(err);
  failed += 1;
} finally {
  server.kill("SIGTERM");
  fs.rmSync(dataDir, { recursive: true, force: true });
}

console.log(failed ? `\nE2E memory FAILED (${failed})` : "\nE2E memory PASSED");
process.exit(failed ? 1 : 0);