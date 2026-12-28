# MCP tool layer (stdio)

Matches the voice architecture: **agents → MCP servers over stdio → external sources**.

| Subprocess (`mcp/servers/`) | Tool | Data source |
|-----------------------------|------|-------------|
| `pubmed.mjs` | `search_literature` | NCBI PubMed E-utilities |
| `openfda.mjs` | `search_drug_label` | openFDA drug labels |
| `rxnorm.mjs` | `resolve_drug_name` | RxNorm REST |

**Client:** `mcp/mcpClient.mjs` — spawns one Node subprocess per server and exposes `callMcpTool`.

**Wiring:**

- `medicalSearch.mjs` — PubMed retrieval via MCP when `STUDENT_MCP_TOOLS=1` (default), with HTTP fallback.
- `voiceStack/agents.mjs` — **research** uses `buildResearchBrief` (MCP PubMed); **drug** calls openFDA + RxNorm MCP before the LLM.

```bash
STUDENT_MCP_TOOLS=1 npm run test:mcp
```

Set `STUDENT_MCP_TOOLS=0` to use direct HTTP only (no subprocesses).