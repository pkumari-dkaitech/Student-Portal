/** Page markers inserted during lecture PDF extraction (`[Page N]`). */

/** Line-anchored marker in extracted PDF text. */
export const PAGE_MARKER_RE = /^\[Page (\d+)\]\s*$/im;

export function pageMarkersInText(raw) {
  const pages = [];
  for (const match of String(raw || "").matchAll(/\[Page (\d+)\]/gi)) {
    const n = Number(match[1]);
    if (Number.isFinite(n)) pages.push(n);
  }
  return pages;
}

export function pageLabelForChunk(chunkText) {
  const pages = pageMarkersInText(chunkText);
  if (!pages.length) return null;
  const start = pages[0];
  const end = pages[pages.length - 1];
  return start === end ? start : `${start}-${end}`;
}