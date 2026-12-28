import assert from "node:assert/strict";
import { callMcpTool, closeMcpClients, searchPubMedViaMcp } from "./mcpClient.mjs";

const query = "heart failure ACE inhibitors";

try {
  const sources = await searchPubMedViaMcp(query, 3);
  assert.ok(Array.isArray(sources), "sources array");
  assert.ok(sources.length > 0, "at least one PubMed hit");
  assert.ok(sources[0].url.includes("pubmed.ncbi.nlm.nih.gov"), "pubmed url");
  console.log("mcp pubmed ok", sources.length, sources[0].title.slice(0, 60));

  const rx = await callMcpTool("rxnorm", "resolve_drug_name", { name: "lisinopril" });
  assert.ok(Array.isArray(rx.concepts), "rxnorm payload");
  console.log("mcp rxnorm", rx.concepts.length ? rx.concepts[0].name : `(skip: ${rx.error || "no hits"})`);

  const fda = await callMcpTool("openfda", "search_drug_label", { drug_name: "lisinopril" });
  assert.ok(Array.isArray(fda.hits), "openfda hits array");
  console.log("mcp openfda", fda.hits.length ? `${fda.hits.length} hits` : `(skip: ${fda.error || "no hits"})`);
} finally {
  await closeMcpClients();
}

console.log("mcp tests passed");