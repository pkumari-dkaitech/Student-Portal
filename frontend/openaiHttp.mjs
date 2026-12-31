/**
 * Injectable OpenAI HTTP layer for tests (captures /chat/completions bodies).
 * Production default: global fetch.
 */
const capture = [];

let responder = null;

function defaultResponder(_url, init, body) {
  const content =
    body?.response_format?.type === "json_object"
      ? JSON.stringify({ claims: [] })
      : "stub-llm-reply";
  return Promise.resolve(
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}

export function resetOpenAiHttpCapture() {
  capture.length = 0;
}

export function getOpenAiHttpCapture() {
  return [...capture];
}

/** @param {(url: string, init: RequestInit, body: object|null) => Promise<Response>|Response} fn */
export function setOpenAiHttpResponder(fn) {
  responder = typeof fn === "function" ? fn : null;
}

export async function openAiHttp(url, init) {
  let body = null;
  if (init?.body) {
    try {
      body = JSON.parse(String(init.body));
    } catch {
      body = null;
    }
  }
  const started = Date.now();
  const impl = responder || defaultResponder;
  const response = await impl(url, init, body);
  let usage = null;
  try {
    const data = await response.clone().json();
    usage = data?.usage || null;
  } catch {
    usage = null;
  }
  capture.push({
    url: String(url),
    body,
    init,
    latency_ms: Date.now() - started,
    usage,
  });
  return response;
}

export function messagesFromCapture(rows = capture) {
  return rows
    .filter((row) => String(row.url).includes("/chat/completions"))
    .map((row) => row.body?.messages)
    .filter(Boolean);
}

export function lastChatCompletionMessages(rows = capture) {
  const all = messagesFromCapture(rows);
  return all.at(-1) || [];
}

export function promptDump(messages) {
  if (!messages?.length) return "";
  return messages
    .map((m) => {
      const content =
        typeof m.content === "string"
          ? m.content
          : Array.isArray(m.content)
            ? m.content.map((p) => p.text || "").join(" ")
            : "";
      return `${m.role}: ${content}`;
    })
    .join("\n---\n");
}