#!/usr/bin/env node
/** MCP server (stdio): PubMed literature search — matches architecture “PubMed (literature)”. */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { searchPubMed } from "../../pubmedFetch.mjs";

const server = new Server({ name: "dkai-pubmed-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "search_literature",
      description: "Search PubMed for medical literature (titles, abstracts, PMIDs, URLs).",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Medical search query" },
          max_results: { type: "number", description: "Max papers (default 8)" },
        },
        required: ["query"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== "search_literature") {
    return { content: [{ type: "text", text: JSON.stringify({ error: "unknown_tool" }) }], isError: true };
  }
  const query = String(request.params.arguments?.query || "").trim();
  if (!query) {
    return { content: [{ type: "text", text: JSON.stringify({ error: "query_required", sources: [] }) }], isError: true };
  }
  const max = Number(request.params.arguments?.max_results) || 8;
  try {
    const sources = await searchPubMed(query, { maxResults: Math.min(12, Math.max(1, max)) });
    return { content: [{ type: "text", text: JSON.stringify({ sources }) }] };
  } catch (err) {
    return {
      content: [{ type: "text", text: JSON.stringify({ error: err.message, sources: [] }) }],
      isError: true,
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);