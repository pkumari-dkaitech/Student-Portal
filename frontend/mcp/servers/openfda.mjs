#!/usr/bin/env node
/** MCP server (stdio): openFDA drug labels — architecture “openFDA (labels, DailyMed)”. */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const server = new Server({ name: "dkai-openfda-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "search_drug_label",
      description: "Fetch FDA drug label excerpts (indications, warnings) from openFDA.",
      inputSchema: {
        type: "object",
        properties: {
          drug_name: { type: "string", description: "Brand or generic drug name" },
        },
        required: ["drug_name"],
      },
    },
  ],
}));

async function searchOpenFda(drugName) {
  const term = encodeURIComponent(String(drugName || "").slice(0, 120));
  if (!term) return { hits: [] };
  const url = `https://api.fda.gov/drug/label.json?search=openfda.generic_name:"${term}"&limit=2`;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`openFDA HTTP ${res.status}`);
  const data = await res.json();
  const hits = (data.results || []).map((row) => ({
    brand: row.openfda?.brand_name?.[0] || row.openfda?.generic_name?.[0] || drugName,
    indications: (row.indications_and_usage || []).join(" ").slice(0, 1500),
    warnings: (row.warnings || row.boxed_warning || []).join(" ").slice(0, 1200),
    set_id: row.set_id || null,
  }));
  return { hits };
}

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== "search_drug_label") {
    return { content: [{ type: "text", text: JSON.stringify({ error: "unknown_tool" }) }], isError: true };
  }
  const drugName = String(request.params.arguments?.drug_name || "").trim();
  if (!drugName) {
    return { content: [{ type: "text", text: JSON.stringify({ error: "drug_name_required" }) }], isError: true };
  }
  try {
    const payload = await searchOpenFda(drugName);
    return { content: [{ type: "text", text: JSON.stringify(payload) }] };
  } catch (err) {
    return { content: [{ type: "text", text: JSON.stringify({ error: err.message, hits: [] }) }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);