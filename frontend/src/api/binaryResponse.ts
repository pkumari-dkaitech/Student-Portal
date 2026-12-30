import type { AxiosResponse } from "axios";

/** Parse JSON error bodies returned while `responseType: "blob"`. */
export async function readBlobErrorDetail(blob: Blob): Promise<string | null> {
  try {
    const text = await blob.text();
    const data = JSON.parse(text) as { detail?: string };
    return typeof data.detail === "string" ? data.detail : null;
  } catch {
    return null;
  }
}

export async function expectAudioBlob(response: AxiosResponse<Blob>): Promise<Blob> {
  const blob = response.data;
  const contentType = String(response.headers?.["content-type"] || blob?.type || "").toLowerCase();
  if (!blob || blob.size < 64) {
    const detail = await readBlobErrorDetail(blob);
    throw new Error(detail || "Audio response was empty.");
  }
  if (contentType.includes("application/json") || contentType.includes("text/")) {
    const detail = await readBlobErrorDetail(blob);
    throw new Error(detail || "Server returned text instead of audio.");
  }
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  if (head[0] === 0x7b || head[0] === 0x5b) {
    const detail = await readBlobErrorDetail(blob);
    throw new Error(detail || "Server returned JSON instead of audio.");
  }
  return blob;
}

export async function expectFileBlob(response: AxiosResponse<Blob>): Promise<Blob> {
  const blob = response.data;
  if (!blob || blob.size < 1) {
    const detail = await readBlobErrorDetail(blob);
    throw new Error(detail || "File download was empty.");
  }
  const contentType = String(response.headers?.["content-type"] || blob?.type || "").toLowerCase();
  if (contentType.includes("application/json")) {
    const detail = await readBlobErrorDetail(blob);
    throw new Error(detail || "File request failed.");
  }
  return blob;
}