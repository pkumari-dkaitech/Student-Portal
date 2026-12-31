/**
 * Attach real medical references and teaching images to AVA study replies.
 * Citations stay in structured fields so the chat can show them as references
 * and TTS can skip them.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { isHealthcareLearningQuery } from "./ava/domainClassification.mjs";
import { stripCitationBlocks } from "./avaPersona.mjs";
import { buildResearchBrief, topPublicCitations } from "./medicalSearch.mjs";
import { sanitizeLogMessage } from "./logSanitize.mjs";

const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_SEARCH_TIMEOUT_MS = 4500;
const CITATION_LIMIT = 4;
const WIKIMEDIA_UA = "DKAI-Student-Portal/1.0 (educational study assistant)";

export function isAvaStudyQuestion(text) {
  const q = String(text || "").trim();
  if (!q) return false;
  if (/^(?:hi|hello|hey|thanks|thank you|bye)[.!? ]*$/i.test(q)) return false;
  if (isHealthcareLearningQuery(q)) return true;
  return /\b(what is|what's|define|definition|explain|how does|mechanism|anatomy|physiology|pathology|histology|pharmacology|diagram|figure|image|photo)\b/i.test(
    q,
  );
}

export function sniffAvaPhoto(data, contentType = "", filename = "") {
  if (!data?.length) return null;
  const type = String(contentType || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  const name = String(filename || "").toLowerCase();
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return { mediaType: "image/png", extension: ".png" };
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { mediaType: "image/jpeg", extension: ".jpg" };
  }
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString("ascii") === "RIFF" &&
    data.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mediaType: "image/webp", extension: ".webp" };
  }
  if (type === "image/png" || name.endsWith(".png")) return { mediaType: "image/png", extension: ".png" };
  if (type === "image/jpeg" || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return { mediaType: "image/jpeg", extension: ".jpg" };
  }
  if (type === "image/webp" || name.endsWith(".webp")) return { mediaType: "image/webp", extension: ".webp" };
  return null;
}

export function validateAvaPhoto(file) {
  if (!file?.data?.length) {
    const err = new Error("Attach a PNG, JPEG, or WebP study image.");
    err.statusCode = 400;
    throw err;
  }
  if (file.data.length > PHOTO_MAX_BYTES) {
    const err = new Error("Use a study image smaller than 8 MB.");
    err.statusCode = 400;
    throw err;
  }
  const kind = sniffAvaPhoto(file.data, file.contentType, file.filename);
  if (!kind) {
    const err = new Error("AVA can read PNG, JPEG, or WebP study images.");
    err.statusCode = 400;
    throw err;
  }
  return kind;
}

function photoRoot() {
  const candidates = [
    process.env.STUDENT_DATA_DIR ? path.join(process.env.STUDENT_DATA_DIR, "ava-photos") : null,
    path.join(process.cwd(), ".data", "ava-photos"),
    path.join("/tmp", "dkai-ava-photos"),
  ].filter(Boolean);
  let lastErr = null;
  for (const candidate of candidates) {
    try {
      const root = path.resolve(candidate);
      fs.mkdirSync(root, { recursive: true });
      fs.accessSync(root, fs.constants.W_OK);
      return root;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("No writable AVA photo directory.");
}

function safeStudentDir(studentId) {
  return String(studentId || "anon").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "anon";
}

export function saveAvaPhoto(studentId, file, kind) {
  const id = crypto.randomUUID();
  const dir = path.join(photoRoot(), safeStudentDir(studentId));
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${id}${kind.extension}`;
  fs.writeFileSync(path.join(dir, filename), file.data);
  return {
    id,
    filename,
    mediaType: kind.mediaType,
    url: `/api/student/assistant/photos/${encodeURIComponent(id)}`,
  };
}

export function readAvaPhoto(studentId, photoId) {
  const id = String(photoId || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const dir = path.join(photoRoot(), safeStudentDir(studentId));
  for (const extension of [".png", ".jpg", ".webp"]) {
    const full = path.join(dir, `${id}${extension}`);
    if (!fs.existsSync(full)) continue;
    const mediaType = extension === ".png" ? "image/png" : extension === ".webp" ? "image/webp" : "image/jpeg";
    return { data: fs.readFileSync(full), mediaType };
  }
  return null;
}

function teachingImageQuery(question) {
  return String(question || "")
    .replace(/\b(what is|what's|define|explain|please|tell me about)\b/gi, " ")
    .replace(/[?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function licenseOk(meta) {
  const license = String(meta?.LicenseShortName?.value || meta?.License?.value || "").toLowerCase();
  if (!license) return true;
  return /cc|public domain|pd-|gfdl/.test(license);
}

function looksLikeTeachingImage(title, mime) {
  const name = String(title || "").toLowerCase();
  if (!/^image\/(jpeg|png|webp|svg\+xml)$/.test(String(mime || ""))) return false;
  if (/\b(logo|icon|flag|coat of arms|signature|portrait of|prevalence|incidence|map)\b/.test(name)) return false;
  return true;
}

function topicTokens(question) {
  return teachingImageQuery(question)
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 3);
}

function titleMatchesTopic(title, question) {
  const tokens = topicTokens(question);
  if (!tokens.length) return false;
  const name = String(title || "").toLowerCase();
  return tokens.some((token) => name.includes(token));
}

function teachingImageScore(title) {
  const name = String(title || "").toLowerCase();
  let score = 0;
  if (/\b(diagram|illustration|scheme|schematic|anatomy|physiology|mechanism|pathway|structure)\b/.test(name)) score += 5;
  if (/\b(chart|graph|plot|statistics)\b/.test(name)) score -= 3;
  if (/\.(svg|png)$/i.test(name)) score += 1;
  return score;
}

async function fetchJson(url, fetchImpl, signal) {
  const response = await fetchImpl(url, {
    headers: { "user-agent": WIKIMEDIA_UA, accept: "application/json" },
    signal,
  });
  if (!response.ok) return null;
  return response.json();
}

async function wikipediaTeachingImage(topic, question, fetchImpl, signal) {
  const searchParams = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    list: "search",
    srsearch: topic,
    srlimit: "3",
  });
  const search = await fetchJson(`https://en.wikipedia.org/w/api.php?${searchParams}`, fetchImpl, signal);
  const hits = (search?.query?.search || []).filter((row) => !/disambiguation/i.test(row.title || ""));
  const title = hits.find((row) => titleMatchesTopic(row.title, question))?.title;
  if (!title) return null;
  const imageParams = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    titles: title,
    prop: "pageimages|info",
    pithumbsize: "900",
    inprop: "url",
  });
  const data = await fetchJson(`https://en.wikipedia.org/w/api.php?${imageParams}`, fetchImpl, signal);
  const page = Object.values(data?.query?.pages || {})[0];
  const url = String(page?.thumbnail?.source || "").trim();
  if (!/^https:\/\//i.test(url)) return null;
  const imageTitle = String(page?.pageimage || `${title} study image`).replace(/_/g, " ");
  if (!looksLikeTeachingImage(imageTitle, "image/png") && !/\.(jpe?g|png|webp|svg)$/i.test(imageTitle)) {
    // Wikipedia pageimage names do not always include a MIME type; keep topic-matching lead images.
  }
  return {
    url,
    title: imageTitle,
    source_url: page?.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    kind: "teaching",
  };
}

async function commonsTeachingImage(topic, question, fetchImpl, signal) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrsearch: `${topic} diagram`,
    gsrnamespace: "6",
    gsrlimit: "12",
    prop: "imageinfo",
    iiprop: "url|mime|extmetadata",
    iiurlwidth: "900",
  });
  const data = await fetchJson(`https://commons.wikimedia.org/w/api.php?${params}`, fetchImpl, signal);
  const pages = Object.values(data?.query?.pages || {})
    .map((page) => ({ page, score: teachingImageScore(page?.title) }))
    .sort((a, b) => b.score - a.score);
  for (const { page } of pages) {
    const info = page?.imageinfo?.[0];
    if (!info || !licenseOk(info.extmetadata) || !looksLikeTeachingImage(page.title, info.mime)) continue;
    if (!titleMatchesTopic(page.title, question)) continue;
    const url = String(info.thumburl || info.url || "").trim();
    if (!/^https:\/\//i.test(url)) continue;
    return {
      url,
      title: String(page.title || "Teaching image").replace(/^File:/i, ""),
      source_url: String(info.descriptionurl || info.url || "").trim() || null,
      kind: "teaching",
    };
  }
  return null;
}

export async function findTeachingImage(question, { fetchImpl = fetch } = {}) {
  const topic = teachingImageQuery(question);
  if (!topic) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_SEARCH_TIMEOUT_MS);
  try {
    return (
      (await commonsTeachingImage(topic, question, fetchImpl, controller.signal)) ||
      (await wikipediaTeachingImage(topic, question, fetchImpl, controller.signal))
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function citationsForStudyQuestion(question, existing = []) {
  const current = topPublicCitations(existing, CITATION_LIMIT);
  if (current.length) return current;
  if (!isAvaStudyQuestion(question)) return [];
  try {
    const evidence = await buildResearchBrief(question, "synthesis");
    return topPublicCitations(evidence?.brief?.sources, CITATION_LIMIT);
  } catch {
    return [];
  }
}

export async function enrichAvaStudyReply(reply, question, { channel = "chat", attachImage = true } = {}) {
  const next = { ...(reply || {}) };
  next.text = stripCitationBlocks(next.text || "");
  if (/could not generate a tutor answer|couldn.?t assemble an answer/i.test(next.text)) {
    next.citations = next.citations || [];
    return next;
  }
  if (!isAvaStudyQuestion(question) && !(next.citations || []).length) {
    next.citations = next.citations || [];
    return next;
  }
  next.citations = await citationsForStudyQuestion(question, next.citations || []);
  if (attachImage && isAvaStudyQuestion(question) && !(next.images || []).length) {
    const image = await findTeachingImage(question);
    if (image) next.images = [image];
  }
  if (next.images?.length) {
    next.tools_used = Array.from(new Set([...(next.tools_used || []), "study-image"]));
  }
  if (next.citations?.length) {
    next.tools_used = Array.from(new Set([...(next.tools_used || []), "citations"]));
  }
  return next;
}

export function avaPhotoSystemPrompt(basePrompt) {
  return [
    basePrompt,
    "The student uploaded a study image. Describe only what is visible, then teach the relevant definition and concepts.",
    "Do not diagnose a patient, prescribe, or write a clinical scan report.",
    "Do not invent labels, measurements, or findings that are not visible.",
    "Do not write URLs, PMIDs, or a References section.",
  ].join(" ");
}

export async function answerAvaPhoto({ question, imageBytes, mediaType, systemPrompt }) {
  const key = (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || "").trim();
  const base = (process.env.OPENAI_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_VISION_MODEL || process.env.OPENAI_MODEL || process.env.LLM_MODEL || "gpt-4o-mini";
  if (!key) {
    const err = new Error("Image reading needs OPENAI_API_KEY on the student portal.");
    err.statusCode = 503;
    throw err;
  }
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 1200,
      messages: [
        { role: "system", content: avaPhotoSystemPrompt(systemPrompt) },
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:${mediaType || "image/png"};base64,${imageBytes.toString("base64")}` },
            },
            {
              type: "text",
              text:
                `Answer this study question about the uploaded medical image.\n` +
                `Start with a clear definition, then explain the visible concepts.\n\nQuestion: ${question}`,
            },
          ],
        },
      ],
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error("ava photo vision failed", response.status, sanitizeLogMessage(detail));
    const err = new Error("AVA could not read that study image just now.");
    err.statusCode = 502;
    throw err;
  }
  const data = await response.json();
  const answer = data?.choices?.[0]?.message?.content?.trim();
  if (!answer) {
    const err = new Error("AVA could not read that study image.");
    err.statusCode = 502;
    throw err;
  }
  return stripCitationBlocks(answer);
}
