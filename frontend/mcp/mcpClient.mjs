/**
 * MCP client: one stdio subprocess per source (PubMed, openFDA, RxNorm).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_DIR = path.join(__dirname, "servers");

const SERVER_SCRIPTS = {
  pubmed: "pubmed.mjs",
  openfda: "openfda.mjs",
  rxnorm: "rxnorm.mjs",
};

/** @type {Map<string, Promise<{client: Client, transport: StdioClientTransport}>>} */
const clients = new Map();

export function mcpToolsEnabled() {
  const v = (process.env.STUDENT_MCP_TOOLS ?? "1").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

async function getClient(serverId) {
  const script = SERVER_SCRIPTS[serverId];
  if (!script) throw new Error(`unknown_mcp_server:${serverId}`);
  if (!clients.has(serverId)) {
    const pending = (async () => {
        const transport = new StdioClientTransport({
          command: process.execPath,
          args: [path.join(MCP_DIR, script)],
          stderr: "inherit",
        });
        const client = new Client({ name: "dkai-student-portal", version: "1.0.0" }, { capabilities: {} });
        await client.connect(transport);
        return { client, transport };
      })();
    clients.set(serverId, pending);
    pending.catch(() => clients.delete(serverId));
  }
  return clients.get(serverId);
}

function parseToolPayload(result) {
  const block = result?.content?.find((row) => row.type === "text");
  const raw = block?.text || "{}";
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}

/**
 * @param {"pubmed"|"openfda"|"rxnorm"} serverId
 * @param {string} toolName
 * @param {Record<string, unknown>} args
 */
export async function callMcpTool(serverId, toolName, args) {
  const { client } = await getClient(serverId);
  const timeoutMs = Number(process.env.STUDENT_MCP_TIMEOUT_MS) || 45_000;
  let timer;
  const result = await Promise.race([
    client.callTool({ name: toolName, arguments: args }),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("mcp_tool_timeout")), timeoutMs); }),
  ]).finally(() => clearTimeout(timer));
  return parseToolPayload(result);
}

export async function mcpConnectionStatus() {
  const status = {};
  await Promise.all(Object.keys(SERVER_SCRIPTS).map(async (serverId) => {
    try {
      const { client } = await getClient(serverId);
      const listed = await client.listTools();
      status[serverId] = { connected: true, tools: (listed.tools || []).map((tool) => tool.name) };
    } catch (err) {
      status[serverId] = { connected: false, error: err.message };
    }
  }));
  return status;
}

export async function searchPubMedViaMcp(query, maxResults = 8) {
  const payload = await callMcpTool("pubmed", "search_literature", { query, max_results: maxResults });
  if (payload?.error && !payload?.sources?.length) throw new Error(payload.error);
  return Array.isArray(payload?.sources) ? payload.sources : [];
}

export async function drugFactsViaMcp(drugName) {
  const [fda, rx] = await Promise.all([
    callMcpTool("openfda", "search_drug_label", { drug_name: drugName }).catch((err) => ({
      error: err.message,
      hits: [],
    })),
    callMcpTool("rxnorm", "resolve_drug_name", { name: drugName }).catch((err) => ({
      error: err.message,
      concepts: [],
    })),
  ]);
  return { openfda: fda, rxnorm: rx };
}

export async function closeMcpClients() {
  for (const [id, promise] of clients) {
    try {
      const { client, transport } = await promise;
      await client.close();
      await transport.close();
    } catch {
      // ignore shutdown errors
    }
    clients.delete(id);
  }
}

process.on("exit", () => {
  void closeMcpClients();
});
