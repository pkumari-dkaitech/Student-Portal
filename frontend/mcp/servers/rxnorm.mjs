#!/usr/bin/env node
/** MCP server (stdio): RxNorm drug names — architecture “RxNorm (drug names)”. */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const server = new Server({ name: "dkai-rxnorm-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "resolve_drug_name",
      description: "Resolve a drug string to RxNorm concepts (RxCUI, name, synonym).",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Drug name to look up" },
        },
        required: ["name"],
      },
    },
  ],
}));

async function resolveRxNorm(name) {
  const q = encodeURIComponent(String(name || "").slice(0, 200));
  if (!q) return { concepts: [] };
  const url = `https://rxnav.nlm.nih.gov/REST/drugs.json?name=${q}`;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`RxNorm HTTP ${res.status}`);
  const data = await res.json();
  const groups = data?.drugGroup?.conceptGroup || [];
  const concepts = [];
  for (const group of groups) {
    for (const prop of group?.conceptProperties || []) {
      concepts.push({
        rxcui: prop.rxcui,
        name: prop.name,
        synonym: prop.synonym || null,
        tty: prop.tty || null,
      });
      if (concepts.length >= 8) break;
    }
    if (concepts.length >= 8) break;
  }
  return { concepts };
}

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== "resolve_drug_name") {
    return { content: [{ type: "text", text: JSON.stringify({ error: "unknown_tool" }) }], isError: true };
  }
  const name = String(request.params.arguments?.name || "").trim();
  if (!name) {
    return { content: [{ type: "text", text: JSON.stringify({ error: "name_required" }) }], isError: true };
  }
  try {
    const payload = await resolveRxNorm(name);
    return { content: [{ type: "text", text: JSON.stringify(payload) }] };
  } catch (err) {
    return { content: [{ type: "text", text: JSON.stringify({ error: err.message, concepts: [] }) }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);