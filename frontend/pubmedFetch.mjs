/**
 * PubMed retrieval via NCBI E-utilities (shared by HTTP and MCP PubMed server).
 */

const MAX_ANSWERS = 8;

function mailtoTool() {
  return (process.env.NCBI_EMAIL || process.env.OPENALEX_MAILTO || "student-portal@dkaitech.com").trim();
}

export function ncbiCommon() {
  const key = String(process.env.NCBI_API_KEY || "").trim();
  const base = `tool=dkai_student_portal&email=${encodeURIComponent(mailtoTool())}`;
  return key ? `${base}&api_key=${encodeURIComponent(key)}` : base;
}

function decodeXmlText(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

async function attachPubMedAbstracts(sources) {
  const ids = sources.map((source) => source.pmid).filter(Boolean);
  if (!ids.length) return sources;
  const url =
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(",")}&${ncbiCommon()}`;
  const response = await fetch(url, { headers: { accept: "application/xml" } });
  if (!response.ok) return sources;
  const xml = await response.text();
  const abstracts = new Map();
  for (const chunk of xml.split(/<PubmedArticle[\s>]/)) {
    const pmid = chunk.match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1];
    if (!pmid) continue;
    const block = chunk.match(/<Abstract>([\s\S]*?)<\/Abstract>/)?.[1] || "";
    const text = [...block.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)]
      .map((match) => {
        const label = match[1].match(/Label="([^"]+)"/)?.[1];
        const body = decodeXmlText(match[2]);
        if (!body) return "";
        return label ? `${label}: ${body}` : body;
      })
      .filter(Boolean)
      .join(" ");
    if (text) abstracts.set(pmid, text.slice(0, 2000));
  }
  return sources.map((source) => {
    const abstract = source.pmid ? abstracts.get(String(source.pmid)) : "";
    return abstract ? { ...source, content: abstract } : source;
  });
}

/** @returns {Promise<Array<{title:string,url:string,content:string,published:string|null,pmid:string}>>} */
export async function searchPubMed(query, { maxResults = MAX_ANSWERS } = {}) {
  const common = ncbiCommon();
  const searchUrl =
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=${maxResults}&sort=relevance&term=${encodeURIComponent(query)}&${common}`;
  const searchRes = await fetch(searchUrl, { headers: { accept: "application/json" } });
  if (!searchRes.ok) throw new Error(`PubMed search HTTP ${searchRes.status}`);
  const searchJson = await searchRes.json();
  const ids = searchJson?.esearchresult?.idlist || [];
  if (!ids.length) return [];

  const summaryUrl =
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}&${common}`;
  const summaryRes = await fetch(summaryUrl, { headers: { accept: "application/json" } });
  if (!summaryRes.ok) throw new Error(`PubMed summary HTTP ${summaryRes.status}`);
  const summaryJson = await summaryRes.json();
  const result = summaryJson?.result || {};
  const sources = [];
  for (const pmid of ids) {
    const row = result[pmid];
    if (!row || typeof row !== "object") continue;
    const title = String(row.title || "").replace(/\s+/g, " ").trim() || `PubMed ${pmid}`;
    const journal = String(row.fulljournalname || row.source || "").trim();
    const published = String(row.pubdate || row.epubdate || "").trim() || null;
    const authors = Array.isArray(row.authors)
      ? row.authors
          .slice(0, 3)
          .map((a) => a.name)
          .filter(Boolean)
          .join(", ")
      : "";
    const content = [authors && `Authors: ${authors}`, journal && `Journal: ${journal}`, published && `Published: ${published}`]
      .filter(Boolean)
      .join(". ");
    sources.push({
      title,
      url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      content,
      published,
      pmid: String(pmid),
    });
  }
  try {
    return await attachPubMedAbstracts(sources);
  } catch (err) {
    console.error("pubmed abstract fetch failed", err.message);
    return sources;
  }
}