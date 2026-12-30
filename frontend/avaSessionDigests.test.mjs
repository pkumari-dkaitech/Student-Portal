import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ava-digests-"));
process.env.STUDENT_DATA_DIR = dataDir;
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

const { initStore } = await import("./studentStore.mjs");
const { appendAvaMessage, deleteAvaSession } = await import("./avaMemory.mjs");
const { updateSessionDigest, getGlobalContext } = await import("./avaSessionDigests.mjs");

await initStore();

const studentA = "student-a";
const sessionA = "session-a";
const sessionB = "session-b";

for (let index = 1; index <= 4; index += 1) {
  await appendAvaMessage(
    studentA,
    sessionA,
    index % 2 ? "user" : "assistant",
    `We are studying gynecology ovarian cysts in session A turn ${index}.`,
  );
}

await updateSessionDigest(studentA, sessionA, { force: true });

const cross = await getGlobalContext(studentA, sessionB, "what were we working on gynecology");
assert.match(cross, /gynecology/i);
assert.match(cross, /Earlier sessions/);

assert.equal(await getGlobalContext("student-b", sessionB, "gynecology"), "");

await deleteAvaSession(studentA, sessionA);
assert.equal(await getGlobalContext(studentA, sessionB, "gynecology"), "");

console.log("avaSessionDigests.test.mjs: ok");