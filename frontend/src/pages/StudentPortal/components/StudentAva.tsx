import React, { useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, Camera, Check, ChevronDown, Ellipsis, FileUp, Loader2, MessageSquare, Mic, MoreVertical, PanelLeft, PanelRight, Pencil, Pin, Plus, Share2, Square, Trash2, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
// Plus = attach; FileUp kept for upload affordance inside the attach menu.
import { getCurrentUser } from "../../../api/auth";
import { API_BASE_URL } from "../../../api/client";
import { useOptionalTheme } from "../../../contexts/ThemeContext";
import {
  sendStudentAva,
  deleteStudentAvaSession,
  fetchStudentAvaSessions,
  sendStudentAvaPhoto,
  sendStudentAvaVoice,
  speakStudentAva,
  uploadLectureNotes,
  type LectureNoteSummary,
  type StudentAvaCitation,
  type StudentAvaImage,
  type StudentAvaQuizSession,
  type StudentAvaReply,
} from "../../../api/student";
import {
  describeMicrophoneError,
  microphoneSupportIssue,
  pickAudioMimeType,
  requestMicrophoneStream,
  startLiveDictation,
} from "../../../utils/microphone";
import { CameraCapture } from "./personalChat/ChatCapture";
import { ChatDialog, ChatMenu } from "./personalChat/ChatControls";
import { LiveSpeakerButton, MessagePlaybackButton } from "./VoicePlaybackButtons";
import { useVoicePlayback } from "./useVoicePlayback";
import { useStudentSession } from "../session";
import { STUDENT_PATHS } from "../routes";
import { relativeTime } from "../ui/format";
import { SidebarResizeHandle } from "../ui/SidebarResizeHandle";
import { portalThemeStyle } from "../ui/tokens";
import { RIGHT_SIDEBAR_LIMITS, RIGHT_SIDEBAR_WIDTH_KEY, useResizablePanel } from "../ui/useResizablePanel";
import {
  hasUserTurn,
  newAvaId,
  readAvaPanelSide,
  readAvaStore,
  sortAvaSessions,
  titleFromTurns,
  upsertAvaSession,
  welcomeTurns,
  writeAvaPanelSide,
  writeAvaStore,
  type AvaChatSession,
  type AvaCitation,
  type AvaImage,
  type AvaPanelSide,
  type AvaPending,
  type AvaTurn,
} from "./studentAvaSessions";
import { validateLectureFile } from "../../../utils/lectureUpload";
import { looksLikeBinaryLeak, sanitizeChatDisplayText } from "../../../utils/displayTextGuard";

type Language = "en" | "hi" | "hinglish" | "el" | "es" | "auto";

const LECTURE_ACCEPT =
  ".pdf,.docx,.txt,.md,.mp3,.m4a,.wav,.ogg,.webm,.mp4,.mov,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,audio/*,video/*";

const field =
  "w-full min-w-0 rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2.5 text-base text-[var(--sp-ink)] outline-none";
const iconButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--sp-bg)] text-[var(--sp-ink)] hover:bg-[var(--sp-action-soft)] disabled:opacity-50";

function avaOwnerId(profileId?: string | null): string {
  return getCurrentUser()?.user_id || profileId || "guest";
}

function errorText(err: unknown): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  return typeof detail === "string" ? detail : "The AI Voice Assistant could not answer just now.";
}

function mediaError(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  if (typeof detail === "string" && detail.trim()) {
    if (/invalid file format/i.test(detail)) {
      return "That recording could not be read. Speak for at least 2–3 seconds, then tap stop. If it keeps failing, try Chrome or Safari and allow microphone access.";
    }
    return detail;
  }
  const name = (error as Error)?.name || "";
  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError" ||
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    name === "NotReadableError" ||
    name === "TrackStartError" ||
    name === "OverconstrainedError" ||
    name === "TimeoutError" ||
    name === "UnsupportedError" ||
    name === "AbortError"
  ) {
    return describeMicrophoneError(error);
  }
  return errorText(error);
}

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function lectureSheet(note: LectureNoteSummary): string {
  const topics = note.notes?.topics ?? [];
  const blocks = [
    note.title,
    ...topics.map((topic) =>
      [
        `Topic: ${topic.name}`,
        `Definition: ${topic.definition}`,
        `Explanation: ${topic.explanation}`,
        topic.examples?.length ? `Examples: ${topic.examples.join("; ")}` : "",
        ...(topic.questions ?? []).map((question) => `Q: ${question.prompt}\nA: ${question.answer}`),
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ];
  return blocks.join("\n\n");
}

function lectureSummary(note: LectureNoteSummary): string {
  const count = note.notes?.topics?.length ?? 0;
  return `${note.title} — ${count} topic${count === 1 ? "" : "s"} from ${note.filename}. Say “quiz me” or “my notes”.`;
}

function mediaUrl(url: string): string {
  if (!url.startsWith("/")) return url;
  return `${API_BASE_URL}${url}`;
}

function spokenAvaText(text: string): string {
  return String(text || "")
    .replace(/\n{0,2}(?:#{1,6}\s*)?(?:references|sources|citations|top sources?)\s*:?\s*\n[\s\S]*$/i, "")
    .replace(/\n{0,2}(?:top sources?|sources?|references?)\s*:\s*[^\n]+/gi, "")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function turnMedia(message: {
  metadata?: { citations?: StudentAvaCitation[]; images?: StudentAvaImage[] };
  citations?: StudentAvaCitation[];
  images?: StudentAvaImage[];
}): Pick<AvaTurn, "citations" | "images"> {
  return {
    citations: message.metadata?.citations || message.citations,
    images: message.metadata?.images || message.images,
  };
}

function AvaAnswerBody({ content }: { content: string }) {
  return (
    <div className="min-w-0 break-words text-sm leading-6 text-[var(--sp-ink)] [&_ol]:mb-2 [&_p]:mb-2 [&_ul]:mb-2 [&>*:last-child]:mb-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }: { children?: React.ReactNode }) => <h3 className="mb-2 mt-1 text-base font-semibold">{children}</h3>,
          h2: ({ children }: { children?: React.ReactNode }) => <h3 className="mb-2 mt-3 text-base font-semibold">{children}</h3>,
          h3: ({ children }: { children?: React.ReactNode }) => <h4 className="mb-1.5 mt-3 text-sm font-semibold">{children}</h4>,
          p: ({ children }: { children?: React.ReactNode }) => <p className="mb-2">{children}</p>,
          ul: ({ children }: { children?: React.ReactNode }) => <ul className="mb-2 list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }: { children?: React.ReactNode }) => <ol className="mb-2 list-decimal space-y-1 pl-5">{children}</ol>,
          li: ({ children }: { children?: React.ReactNode }) => <li className="min-w-0 break-words">{children}</li>,
          strong: ({ children }: { children?: React.ReactNode }) => <strong className="font-semibold">{children}</strong>,
          a: ({ href, children }: { href?: string; children?: React.ReactNode }) => (
            <a href={href} target="_blank" rel="noreferrer" className="break-words underline">
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function AvaTurnMedia({ images, citations }: { images?: AvaImage[]; citations?: AvaCitation[] }) {
  const visibleImages = (images || []).filter((image) => image.url);
  const visibleCitations = (citations || []).filter((source) => source.title || source.url);
  if (!visibleImages.length && !visibleCitations.length) return null;
  return (
    <div className="mt-3 space-y-3">
      {visibleImages.map((image) => (
        <figure key={`${image.url}-${image.title}`} className="overflow-hidden rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)]">
          <img src={mediaUrl(image.url)} alt={image.title || "Medical study image"} className="max-h-72 w-full object-contain" />
          <figcaption className="px-3 py-2 text-xs text-[var(--sp-ink-soft)]">
            {image.source_url ? (
              <a href={image.source_url} target="_blank" rel="noreferrer" className="underline">
                {image.title || "Study image"}
              </a>
            ) : (
              image.title || "Study image"
            )}
          </figcaption>
        </figure>
      ))}
      {visibleCitations.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--sp-ink-soft)]">References</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs text-[var(--sp-ink-soft)]">
            {visibleCitations.map((source, index) => (
              <li key={`${source.url || source.title}-${index}`}>
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noreferrer" className="underline">
                    {source.title || source.url}
                  </a>
                ) : (
                  source.title
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

const StudentAva: React.FC = () => {
  const theme = useOptionalTheme()?.theme ?? "light";
  const portalStyle = useMemo(() => portalThemeStyle(theme === "dark"), [theme]);
  const { profile } = useStudentSession();
  const ownerId = avaOwnerId(profile?.id);
  const [turns, setTurns] = useState<AvaTurn[]>(welcomeTurns);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<AvaPending>(null);
  const [language, setLanguage] = useState<Language>("en");
  const [speakReplies, setSpeakReplies] = useState(true);
  const voice = useVoicePlayback((text) => speakStudentAva(text, language), language);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [panelSide, setPanelSide] = useState<AvaPanelSide>("right");
  const historyResize = useResizablePanel({
    storageKey: RIGHT_SIDEBAR_WIDTH_KEY,
    ...RIGHT_SIDEBAR_LIMITS,
    invert: panelSide === "right",
  });
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingDelete, setPendingDelete] = useState<AvaChatSession | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingClearAll, setPendingClearAll] = useState(false);
  const [sessions, setSessions] = useState<AvaChatSession[]>([]);
  const [activeId, setActiveId] = useState(newAvaId);
  const [storeReady, setStoreReady] = useState(false);
  const [liveQuiz, setLiveQuiz] = useState<StudentAvaQuizSession | null>(null);
  const lectureInput = useRef<HTMLInputElement | null>(null);
  const uploadedNames = useRef<string[]>([]);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const started = useRef(0);
  const handoffSessionId = useRef<string | null>(null);
  const takeHandoffSessionId = () => {
    const id = handoffSessionId.current;
    handoffSessionId.current = null;
    return id ?? undefined;
  };
  const liveDictation = useRef<{ stop: () => void } | null>(null);
  const pendingVoiceUserId = useRef<string | null>(null);
  const liveCaptionRef = useRef("");
  const [liveCaption, setLiveCaption] = useState("");

  const push = (role: AvaTurn["role"], content: string, extras: Pick<AvaTurn, "citations" | "images"> = {}) => {
    const id = `${Date.now()}-${role}-${Math.random().toString(16).slice(2)}`;
    const safe = role === "assistant" ? sanitizeChatDisplayText(content) : content;
    setTurns((current) => [...current, { id, role, content: safe, ...extras }]);
    return id;
  };

  const pushAssistantReply = (reply: StudentAvaReply, prefix?: string) => {
    const text = prefix ? `${prefix}\n\n${reply.text}` : reply.text;
    return push("assistant", text, { citations: reply.citations, images: reply.images });
  };

  const patchTurn = (turnId: string, content: string) => {
    setTurns((current) => current.map((turn) => (turn.id === turnId ? { ...turn, content } : turn)));
  };

  const stopLiveDictation = () => {
    liveDictation.current?.stop();
    liveDictation.current = null;
  };

  const resetLiveCaption = () => {
    liveCaptionRef.current = "";
    setLiveCaption("");
  };

  const beginSpokenTurn = () => {
    voice.unlock();
    if (speakReplies) voice.armLive();
  };

  const finishSpokenTurn = (messageId: string, text: string) => {
    if (!speakReplies) {
      voice.dismissLive();
      return;
    }
    void voice.playLive(messageId, text);
  };

  const stopTracks = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
    chunks.current = [];
    setRecording(false);
    setElapsed(0);
  };

  useEffect(() => () => {
    stopTracks();
  }, []);

  useEffect(() => {
    if (!recording) return;
    const tick = window.setInterval(() => setElapsed(Math.floor((Date.now() - started.current) / 1000)), 250);
    return () => window.clearInterval(tick);
  }, [recording]);

  useEffect(() => {
    const store = readAvaStore(ownerId);
    setSessions(store.sessions);
    const active = store.sessions.find((row) => row.id === store.activeId) ?? store.sessions[0];
    if (active) {
      setActiveId(active.id);
      setTurns(active.turns.length ? active.turns : welcomeTurns());
      setPending(active.pending ?? null);
    } else {
      setActiveId(newAvaId());
      setTurns(welcomeTurns());
      setPending(null);
    }
    setDraft("");
    setError(null);
    const sharedId = new URLSearchParams(window.location.search).get("chat");
    const shared = sharedId ? store.sessions.find((row) => row.id === sharedId) : undefined;
    if (shared) {
      setActiveId(shared.id);
      setTurns(shared.turns.length ? shared.turns : welcomeTurns());
      setPending(shared.pending ?? null);
      setHistoryOpen(true);
    }
    setPanelSide(readAvaPanelSide(ownerId));
    setStoreReady(true);
  }, [ownerId]);

  useEffect(() => {
    if (!storeReady || ownerId === "guest") return;
    let cancelled = false;
    void fetchStudentAvaSessions().then((remote) => {
      if (cancelled || !remote.length) return;
      setSessions((current) => {
        let merged = current;
        for (const row of remote) {
          const local = merged.find((item) => item.id === row.id);
          merged = upsertAvaSession(merged, {
            id: row.id,
            title: local?.customTitle || row.title || "Untitled Chat",
            customTitle: local?.customTitle,
            pinned: local?.pinned,
            archived: local?.archived,
            updatedAt: row.updated_at,
            turns: row.messages.map((message) => ({
              id: message.id,
              role: message.role,
              content: message.content,
              ...turnMedia(message),
            })),
          });
        }
        writeAvaStore(ownerId, { sessions: merged, activeId });
        return merged;
      });
    }).catch(() => {
      // Local cache remains usable while the server is unavailable.
    });
    return () => { cancelled = true; };
  }, [storeReady, ownerId]);

  useEffect(() => {
    const names: string[] = [];
    const seen = new Set<string>();
    const add = (raw: string) => {
      const name = raw.trim();
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return;
      seen.add(key);
      names.push(name);
    };
    for (const turn of turns) {
      if (turn.role !== "user") continue;
      const content = turn.content.trim();
      if (content.startsWith("Uploaded ")) add(content.slice("Uploaded ".length));
      const paren = content.match(/\(Uploaded ([^)]+)\)/gi) || [];
      for (const chunk of paren) {
        const inner = /\(Uploaded ([^)]+)\)/i.exec(chunk);
        if (inner?.[1]) add(inner[1]);
      }
    }
    uploadedNames.current = names.slice(-8);
  }, [turns]);

  useEffect(() => {
    if (!storeReady) return;
    setSessions((current) => {
      let next = current;
      if (hasUserTurn(turns)) {
        const existing = current.find((row) => row.id === activeId);
        next = upsertAvaSession(current, {
          id: activeId,
          title: existing?.customTitle?.trim() || titleFromTurns(turns),
          customTitle: existing?.customTitle,
          pinned: existing?.pinned,
          archived: existing?.archived,
          updatedAt: new Date().toISOString(),
          turns,
          pending,
        });
      }
      writeAvaStore(ownerId, { sessions: next, activeId });
      return next;
    });
  }, [turns, pending, activeId, ownerId, storeReady]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const startNewChat = () => {
    if (busy) return;
    stopTracks();
    voice.reset();
    handoffSessionId.current = activeId;
    const nextId = newAvaId();
    setActiveId(nextId);
    setTurns(welcomeTurns());
    setPending(null);
    setDraft("");
    setError(null);
    writeAvaStore(ownerId, { sessions, activeId: nextId });
  };

  const openChat = (session: AvaChatSession) => {
    if (busy || session.id === activeId) return;
    stopTracks();
    voice.reset();
    setActiveId(session.id);
    setTurns(session.turns.length ? session.turns : welcomeTurns());
    setPending(session.pending ?? null);
    setDraft("");
    setError(null);
    setHistoryOpen(false);
  };

  const removeChat = (sessionId: string) => {
    if (busy) return;
    const next = sessions.filter((row) => row.id !== sessionId);
    void deleteStudentAvaSession(sessionId).catch(() => setNotice("Removed locally; server deletion will need retry."));
    setSessions(next);
    if (sessionId === activeId) {
      stopTracks();
      voice.reset();
      const nextId = newAvaId();
      setActiveId(nextId);
      setTurns(welcomeTurns());
      setPending(null);
      setDraft("");
      setError(null);
      writeAvaStore(ownerId, { sessions: next, activeId: nextId });
      return;
    }
    writeAvaStore(ownerId, { sessions: next, activeId });
  };

  const patchSession = (sessionId: string, patch: Partial<AvaChatSession>) => {
    setSessions((current) => {
      const next = sortAvaSessions(current.map((row) => (row.id === sessionId ? { ...row, ...patch } : row)));
      writeAvaStore(ownerId, { sessions: next, activeId });
      return next;
    });
  };

  const moveHistory = () => {
    setPanelSide((side) => {
      const next = side === "right" ? "left" : "right";
      writeAvaPanelSide(ownerId, next);
      return next;
    });
  };

  const beginRename = (session: AvaChatSession) => {
    setRenamingId(session.id);
    setRenameDraft(session.customTitle?.trim() || session.title);
  };

  const commitRename = (sessionId: string) => {
    const title = renameDraft.trim();
    if (title) patchSession(sessionId, { customTitle: title, title });
    setRenamingId(null);
  };

  const shareChat = async (session: AvaChatSession) => {
    const url = `${window.location.origin}${STUDENT_PATHS.assistant}?chat=${encodeURIComponent(session.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied");
    } catch {
      setNotice(url);
    }
  };

  const attachLectureFile = async (file: File) => {
    const reason = await validateLectureFile(file);
    if (reason) {
      setError(reason);
      return;
    }
    setError(null);
    setPendingFile(file);
  };

  const send = async (message: string, token?: string) => {
    const text = message.trim();
    const file = pendingFile;
    if ((!text && !file) || busy) return;
    beginSpokenTurn();
    setBusy(true);
    setError(null);
    setDraft("");
    setPendingFile(null);
    try {
      if (file && !token) {
        const reject = await validateLectureFile(file);
        if (reject) {
          setError(reject);
          return;
        }
        setUploading(true);
        push("user", text ? `Uploaded ${file.name}\n${text}` : `Uploaded ${file.name}`);
        const note = await uploadLectureNotes(file);
        const sheet = note.assistant_text?.trim() || lectureSheet(note);
        if (looksLikeBinaryLeak(sheet)) {
          setError(
            "That file was not processed as readable lecture text (often an MP3 mistaken for a document). " +
              "Restart the API if you just updated, then upload again — audio/video will be transcribed first.",
          );
          return;
        }
        uploadedNames.current = [...uploadedNames.current, `note:${note.id}`, note.filename || file.name].slice(-8);
        if (text) {
          const reply = await sendStudentAva(
            text,
            undefined,
            uploadedNames.current,
            language,
            activeId,
            true,
            takeHandoffSessionId(),
          );
          const messageId = pushAssistantReply(reply, sheet);
          setPending(reply.pending_confirmation);
          finishSpokenTurn(messageId, spokenAvaText(reply.text));
        } else {
          const messageId = push("assistant", sheet);
          finishSpokenTurn(messageId, lectureSummary(note));
        }
        return;
      }
      if (!text) return;
      if (!token) push("user", text);
      const reply = await sendStudentAva(
        text,
        token,
        uploadedNames.current,
        language,
        activeId,
        true,
        takeHandoffSessionId(),
      );
      const messageId = pushAssistantReply(reply);
      setPending(reply.pending_confirmation);
      setLiveQuiz(reply.quiz_session ?? null);
      finishSpokenTurn(messageId, spokenAvaText(reply.text));
    } catch (err) {
      voice.dismissLive();
      setError(errorText(err));
    } finally {
      setUploading(false);
      setBusy(false);
    }
  };

  const clearPendingVoiceTurns = () => {
    const pendingId = pendingVoiceUserId.current;
    pendingVoiceUserId.current = null;
    setTurns((current) =>
      current.filter((turn) => turn.id !== pendingId && turn.content !== "Transcribing your voice…"),
    );
  };

  const sendClip = async (audio: Blob) => {
    const file = pendingFile;
    const captionFallback = liveCaptionRef.current.trim();
    beginSpokenTurn();
    setBusy(true);
    setError(null);
    setPendingFile(null);
    try {
      let sheet = "";
      if (file) {
        const reject = await validateLectureFile(file);
        if (reject) {
          setError(reject);
          return;
        }
        setUploading(true);
        const note = await uploadLectureNotes(file);
        uploadedNames.current = [...uploadedNames.current, `note:${note.id}`, note.filename || file.name].slice(-8);
        sheet = note.assistant_text?.trim() || lectureSheet(note);
      }
      let reply: StudentAvaReply;
      try {
        reply = await sendStudentAvaVoice(
          audio,
          language,
          uploadedNames.current,
          activeId,
          true,
          takeHandoffSessionId(),
          captionFallback,
        );
      } catch (voiceErr) {
        if (!captionFallback) throw voiceErr;
        reply = await sendStudentAva(
          captionFallback,
          undefined,
          uploadedNames.current,
          language,
          activeId,
          true,
          takeHandoffSessionId(),
        );
        reply = { ...reply, transcript: captionFallback };
      }
      const spoken = reply.transcript?.trim() || "";
      const spokenPart = spoken || captionFallback;
      const userText =
        [file ? `Uploaded ${file.name}` : "", spokenPart].filter(Boolean).join("\n") ||
        (file ? `Uploaded ${file.name}` : "Voice message");
      if (pendingVoiceUserId.current) {
        patchTurn(pendingVoiceUserId.current, userText);
        pendingVoiceUserId.current = null;
      } else {
        push("user", userText);
      }
      setTurns((current) => current.filter((turn) => turn.content !== "Transcribing your voice…"));
      resetLiveCaption();
      const messageId = pushAssistantReply(reply, sheet || undefined);
      setPending(reply.pending_confirmation);
      setLiveQuiz(reply.quiz_session ?? null);
      finishSpokenTurn(messageId, spokenAvaText(reply.text));
    } catch (err) {
      voice.dismissLive();
      clearPendingVoiceTurns();
      resetLiveCaption();
      setError(mediaError(err));
      if (file) setPendingFile(file);
    } finally {
      setUploading(false);
      setBusy(false);
    }
  };

  const finish = (sendClipNow: boolean) => {
    const live = recorder.current;
    if (sendClipNow) setBusy(true);
    if (!live || live.state === "inactive") {
      stopTracks();
      if (sendClipNow) {
        setBusy(false);
        setError("No audio was captured. Press the microphone, speak, then press the square to send.");
      }
      return;
    }
    live.onstop = () => {
      stopLiveDictation();
      const blob = new Blob(chunks.current, { type: live.mimeType || "audio/webm" });
      stopTracks();
      if (!sendClipNow) {
        resetLiveCaption();
        pendingVoiceUserId.current = null;
        return;
      }
      if (blob.size < 1024) {
        resetLiveCaption();
        setBusy(false);
        setError("No audio was captured. Press the microphone, speak for a few seconds, then press the square to send.");
        return;
      }
      const preview = liveCaptionRef.current.trim();
      pendingVoiceUserId.current = push("user", preview || "Transcribing your voice…");
      void sendClip(blob);
    };
    try {
      if (live.state === "recording") live.requestData();
    } catch {
      /* requestData is missing in some browsers; stop() still flushes. */
    }
    live.stop();
  };

  const clearAllChats = () => {
    void Promise.allSettled(sessions.map((session) => deleteStudentAvaSession(session.id)));
    const nextId = newAvaId();
    writeAvaStore(ownerId, { sessions: [], activeId: nextId });
    setSessions([]);
    setActiveId(nextId);
    setTurns(welcomeTurns());
    setPending(null);
    setPendingFile(null);
    uploadedNames.current = [];
    setPendingClearAll(false);
    setNotice("Chat history cleared.");
  };

  const sendPhoto = async (photo: File) => {
    setCameraOpen(false);
    beginSpokenTurn();
    setBusy(true);
    setError(null);
    const question = draft.trim() || "What is shown in this study image?";
    const previewUrl = URL.createObjectURL(photo);
    push("user", `${question} (photo)`, {
      images: [{ url: previewUrl, title: "Uploaded study image", kind: "upload" }],
    });
    setDraft("");
    try {
      const reply = await sendStudentAvaPhoto(photo, question, activeId);
      const messageId = pushAssistantReply(reply);
      setPending(reply.pending_confirmation);
      finishSpokenTurn(messageId, spokenAvaText(reply.text));
    } catch (err) {
      voice.dismissLive();
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const startRecording = async () => {
    if (busy || pending || recording) return;
    const supportIssue = microphoneSupportIssue();
    if (supportIssue) {
      setError(supportIssue);
      return;
    }
    setError(null);
    try {
      voice.unlock();
      const media = await requestMicrophoneStream();
      stream.current = media;
      chunks.current = [];
      const mimeType = pickAudioMimeType();
      const session = mimeType ? new MediaRecorder(media, { mimeType }) : new MediaRecorder(media);
      recorder.current = session;
      session.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      resetLiveCaption();
      pendingVoiceUserId.current = null;
      stopLiveDictation();
      liveDictation.current = startLiveDictation(language, (text) => {
        liveCaptionRef.current = text;
        setLiveCaption(text);
      });
      session.start(250);
      started.current = Date.now();
      setElapsed(0);
      setRecording(true);
    } catch (err) {
      stopLiveDictation();
      resetLiveCaption();
      stopTracks();
      setError(mediaError(err));
    }
  };

  const orderedSessions = sortAvaSessions(sessions);
  const visibleSessions = orderedSessions.filter((session) => !session.archived);
  const archivedSessions = orderedSessions.filter((session) => session.archived);
  const historyOnLeft = panelSide === "left";

  const renderSession = (session: AvaChatSession) => {
    const active = session.id === activeId;
    const renaming = renamingId === session.id;
    return (
      <li key={session.id}>
        <div
          className={[
            "group flex min-w-0 items-center gap-1 rounded-xl border px-2 py-2 transition-colors",
            active
              ? "border-[var(--sp-action)] bg-[var(--sp-action-soft)]"
              : "border-transparent bg-[var(--sp-bg)] hover:border-[var(--sp-line)]",
          ].join(" ")}
        >
          {renaming ? (
            <input
              aria-label={`Rename ${session.title}`}
              value={renameDraft}
              autoFocus
              onChange={(event) => setRenameDraft(event.target.value)}
              onBlur={() => commitRename(session.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitRename(session.id);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setRenamingId(null);
                }
              }}
              className="min-w-0 flex-1 rounded-lg border border-[var(--sp-line)] bg-[var(--sp-surface)] px-2 py-1 text-sm text-[var(--sp-ink)] outline-none"
            />
          ) : (
            <button
              type="button"
              disabled={busy}
              aria-label={`Open ${session.title}${session.pinned ? ", pinned" : ""}`}
              aria-current={active ? "true" : undefined}
              onClick={() => openChat(session)}
              className="flex min-w-0 flex-1 items-start gap-1.5 rounded-lg px-1 py-0.5 text-left disabled:opacity-60"
            >
              {session.pinned && <Pin size={12} aria-hidden="true" className="mt-1 shrink-0 text-[var(--sp-action)]" />}
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-[var(--sp-ink)]">{session.title}</span>
                <span className="mt-0.5 block text-[11px] text-[var(--sp-ink-soft)]">{relativeTime(session.updatedAt)}</span>
              </span>
            </button>
          )}
          <ChatMenu
            label={`Chat actions for ${session.title}`}
            icon={<MoreVertical size={16} aria-hidden="true" />}
            portalStyle={portalStyle}
            disabled={busy || renaming}
            triggerClassName="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[var(--sp-ink-soft)] hover:bg-[var(--sp-action-soft)] disabled:opacity-40"
            items={[
              {
                label: session.pinned ? "Unpin" : "Pin",
                icon: <Pin size={15} aria-hidden="true" />,
                action: () => patchSession(session.id, { pinned: !session.pinned }),
              },
              {
                label: "Rename",
                icon: <Pencil size={15} aria-hidden="true" />,
                action: () => beginRename(session),
              },
              {
                label: "Share",
                icon: <Share2 size={15} aria-hidden="true" />,
                action: () => void shareChat(session),
              },
              {
                label: session.archived ? "Unarchive" : "Archive",
                icon: session.archived ? <ArchiveRestore size={15} aria-hidden="true" /> : <Archive size={15} aria-hidden="true" />,
                action: () => patchSession(session.id, { archived: !session.archived }),
              },
              {
                label: "Delete",
                icon: <Trash2 size={15} aria-hidden="true" />,
                destructive: true,
                divider: true,
                action: () => setPendingDelete(session),
              },
            ]}
          />
        </div>
      </li>
    );
  };

  const historyPanel = (
    <aside
      data-side={panelSide}
      aria-label="Chat history"
      style={{ width: historyResize.width }}
      className={[
        "relative z-20 min-h-0 max-w-[88vw] flex-col bg-[var(--sp-surface)] lg:h-full lg:max-w-none lg:shrink-0",
        historyOnLeft ? "lg:order-first" : "lg:order-last",
        historyOpen
          ? `absolute inset-y-0 flex shadow-xl ${historyOnLeft ? "left-0" : "right-0"}`
          : "hidden",
      ].join(" ")}
    >
      <SidebarResizeHandle
        label="Resize chat history"
        active={historyResize.dragging}
        edge={historyOnLeft ? "right" : "left"}
        onMouseDown={historyResize.onMouseDown}
        onDoubleClick={historyResize.reset}
      />
      <div className="flex items-center justify-between gap-2 border-b border-[var(--sp-line)] px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--sp-action)]">Chat</p>
          <h2 className="mt-1 text-base font-semibold text-[var(--sp-ink)]">New chat &amp; history</h2>
        </div>
        <button
          type="button"
          aria-label={historyOnLeft ? "Move chat history to the right" : "Move chat history to the left"}
          title={historyOnLeft ? "Move to the right" : "Move to the left"}
          onClick={moveHistory}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--sp-line)] bg-[var(--sp-bg)] text-[var(--sp-ink)] transition-colors hover:bg-[var(--sp-action-soft)]"
        >
          {historyOnLeft ? <PanelRight size={16} aria-hidden="true" /> : <PanelLeft size={16} aria-hidden="true" />}
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {notice && <p className="text-xs font-medium text-[var(--sp-action)]" role="status">{notice}</p>}
        <button
          type="button"
          disabled={busy}
          onClick={startNewChat}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--sp-action)] px-4 py-2.5 text-sm font-semibold text-[var(--sp-action-ink)] transition-colors hover:opacity-95 disabled:opacity-60"
        >
          <Plus size={16} aria-hidden="true" />
          New Chat
        </button>
        <button
          type="button"
          disabled={busy || (sessions.length === 0 && !hasUserTurn(turns))}
          onClick={() => setPendingClearAll(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--sp-line)] bg-[var(--sp-bg)] px-4 py-2 text-sm font-semibold text-[var(--sp-ink)] hover:bg-[var(--sp-action-soft)] disabled:opacity-50"
        >
          <Trash2 size={16} aria-hidden="true" />
          Clear all history
        </button>
        <div className="space-y-2.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--sp-ink-soft)]">
            <MessageSquare size={13} className="text-[var(--sp-action)]" aria-hidden="true" />
            Chat History
          </h3>
          {visibleSessions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--sp-line)] bg-[var(--sp-bg)] p-3 text-xs text-[var(--sp-ink-soft)]">
              No chat history yet
            </p>
          ) : (
            <ul className="space-y-1.5">{visibleSessions.map(renderSession)}</ul>
          )}
        </div>
        {archivedSessions.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--sp-ink-soft)]">
              <Archive size={13} className="text-[var(--sp-action)]" aria-hidden="true" />
              Archived
            </h3>
            <ul className="space-y-1.5">{archivedSessions.map(renderSession)}</ul>
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <div data-side={panelSide} className="relative flex h-full min-h-0 w-full flex-1 flex-col">
      <section className="relative z-0 flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--sp-surface)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--sp-line)] px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--sp-action)]">AI Voice Assistant</p>
            <h2 className="truncate text-base font-semibold text-[var(--sp-ink)]">Your study assistant</h2>
          </div>
          <button
            type="button"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--sp-line)] bg-[var(--sp-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--sp-ink)] transition-colors hover:bg-[var(--sp-action-soft)]"
          >
            <MessageSquare size={14} aria-hidden="true" />
            <span>{historyOpen ? "Hide history" : "Chat history"}</span>
            <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${historyOpen ? "rotate-180" : ""}`} />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {turns.map((turn) => (
            turn.role === "assistant" ? (
              <div
                key={turn.id}
                className="max-w-full rounded-2xl bg-[var(--sp-bg)] px-3.5 py-2.5 text-sm leading-6 text-[var(--sp-ink)] sm:max-w-[40rem]"
              >
                <AvaAnswerBody content={turn.content} />
                <AvaTurnMedia images={turn.images} citations={turn.citations} />
                <div className="mt-2 flex justify-end">
                  <MessagePlaybackButton
                    active={voice.activeMessageId === turn.id}
                    status={voice.playbackStatus}
                    onClick={() => {
                      if (voice.activeSource === "live" && voice.activeMessageId === turn.id) {
                        voice.toggleLiveSpeaker();
                        return;
                      }
                      void voice.toggleMessagePlayback(turn.id, voice.urlFor(turn.id), spokenAvaText(turn.content));
                    }}
                  />
                </div>
              </div>
            ) : (
              <div
                key={turn.id}
                className="ml-auto max-w-full rounded-2xl bg-[var(--sp-action)] px-3.5 py-2.5 text-sm leading-6 text-[var(--sp-action-ink)] sm:max-w-[40rem]"
              >
                <p className="break-words whitespace-pre-wrap">{turn.content}</p>
                <AvaTurnMedia images={turn.images} />
              </div>
            )
          ))}
        </div>
        {liveQuiz && (
          <div className="border-t border-[var(--sp-line)] bg-[var(--sp-bg)] px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--sp-action)]">
              Quiz · {liveQuiz.topic} ({liveQuiz.question_index + 1}/{liveQuiz.total}) · Score {liveQuiz.score}
            </p>
            <p className="mt-2 text-sm font-medium text-[var(--sp-ink)]">{liveQuiz.stem}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {liveQuiz.options.map((option, index) => (
                <button
                  key={`${liveQuiz.question_index}-${index}`}
                  type="button"
                  disabled={busy}
                  onClick={() => void send(String.fromCharCode(65 + index))}
                  className="rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2.5 text-left text-sm text-[var(--sp-ink)] hover:border-[var(--sp-action)] disabled:opacity-50"
                >
                  <span className="font-semibold">{String.fromCharCode(65 + index)}.</span> {option}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-[var(--sp-ink-soft)]">Answers are revealed after you pick A–D.</p>
          </div>
        )}
        {pending && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--sp-line)] bg-[var(--sp-bg)] px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-[var(--sp-ink)]">{pending.summary}</p>
            <button type="button" disabled={busy} onClick={() => void send("Confirmed.", pending.token)} className="rounded-xl bg-[var(--sp-action)] px-3 py-2 text-sm font-semibold text-[var(--sp-action-ink)]">
              Confirm
            </button>
            <button type="button" disabled={busy} onClick={() => setPending(null)} className="rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm font-semibold text-[var(--sp-ink)]">
              Cancel
            </button>
          </div>
        )}
        {pendingFile && (
          <div className="flex items-center gap-2 border-t border-[var(--sp-line)] bg-[var(--sp-bg)] px-4 py-2">
            <FileUp size={16} className="shrink-0 text-[var(--sp-action)]" aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate text-sm text-[var(--sp-ink)]">{pendingFile.name}</p>
            <button
              type="button"
              aria-label="Remove attachment"
              className="rounded-full p-1 text-[var(--sp-ink-soft)] hover:bg-[var(--sp-surface)]"
              onClick={() => setPendingFile(null)}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <form
          className="flex flex-col gap-2 border-t border-[var(--sp-line)] px-4 py-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || recording) return;
            void send(draft);
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Message the AI Voice Assistant</span>
            <input
              value={recording ? liveCaption : draft}
              onChange={(event) => setDraft(event.target.value)}
              readOnly={recording}
              disabled={!!pending || busy}
              aria-live={recording ? "polite" : undefined}
              placeholder={
                recording
                  ? liveCaption
                    ? "Listening… your words appear here as you speak"
                    : "Listening… speak now (live captions when your browser supports them)"
                  : pendingFile
                    ? "Add a message with this file (optional)"
                    : "Ask, attach a file with +, or press the microphone"
              }
              className={field}
            />
          </label>
          <button
            type="submit"
            disabled={busy || !!pending || recording || (!draft.trim() && !pendingFile)}
            className="w-full shrink-0 rounded-xl bg-[var(--sp-action)] px-4 py-2.5 text-sm font-semibold text-[var(--sp-action-ink)] disabled:opacity-60 sm:w-auto"
          >
            Send
          </button>
        </form>
        <div className="flex items-center gap-1 px-4 pb-3">
        <LiveSpeakerButton
          visible={voice.activeSource === "live"}
          status={voice.playbackStatus}
          onClick={voice.toggleLiveSpeaker}
          className={iconButton}
        />
        {recording ? (
          <>
            <p className="mr-2 text-sm font-semibold text-red-600" role="status">Recording {clock(elapsed)}</p>
            <button type="button" aria-label="Send recording" title="Send recording" className={iconButton} onClick={() => finish(true)}>
              <Square size={18} fill="currentColor" />
            </button>
            <button type="button" aria-label="Cancel recording" title="Cancel recording" className={iconButton} onClick={() => finish(false)}>
              <X size={18} />
            </button>
          </>
        ) : (
          <button
            type="button"
            aria-label="Record voice"
            title="Record voice"
            disabled={busy || !!pending}
            className={iconButton}
            onClick={() => void startRecording()}
          >
            <Mic size={18} />
          </button>
        )}
        <ChatMenu
          label="Attach file"
          icon={uploading ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} aria-hidden="true" />}
          up
          disabled={busy || !!pending || recording || uploading}
          triggerClassName={iconButton}
          portalStyle={portalStyle}
          items={[
            {
              label: "Upload lecture (PDF, DOCX, text, or A/V to transcribe)",
              icon: <FileUp size={15} aria-hidden="true" />,
              action: () => lectureInput.current?.click(),
            },
            {
              label: "Open camera",
              icon: <Camera size={15} aria-hidden="true" />,
              action: () => setCameraOpen(true),
            },
          ]}
        />
        <input
          ref={lectureInput}
          type="file"
          hidden
          accept={LECTURE_ACCEPT}
          aria-label="Choose lecture file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void attachLectureFile(file);
          }}
        />
        <ChatMenu
          label="Voice settings"
          icon={<Ellipsis size={18} aria-hidden="true" />}
          up
          left
          disabled={recording}
          triggerClassName={iconButton}
          portalStyle={portalStyle}
          items={[
            {
              label: "English",
              icon: language === "en" ? <Check size={15} /> : <span className="inline-block w-[15px]" />,
              action: () => setLanguage("en"),
            },
            { label: "Hindi", icon: language === "hi" ? <Check size={15} /> : <span className="inline-block w-[15px]" />, action: () => setLanguage("hi") },
            { label: "Hinglish", icon: language === "hinglish" ? <Check size={15} /> : <span className="inline-block w-[15px]" />, action: () => setLanguage("hinglish") },
            { label: "Greek (Ελληνικά)", icon: language === "el" ? <Check size={15} /> : <span className="inline-block w-[15px]" />, action: () => setLanguage("el") },
            { label: "Spanish (Español)", icon: language === "es" ? <Check size={15} /> : <span className="inline-block w-[15px]" />, action: () => setLanguage("es") },
            { label: "Auto-detect language", icon: language === "auto" ? <Check size={15} /> : <span className="inline-block w-[15px]" />, action: () => setLanguage("auto") },
            {
              label: speakReplies ? "Spoken replies on" : "Spoken replies off",
              icon: speakReplies ? <Check size={15} /> : <span className="inline-block w-[15px]" />,
              action: () => setSpeakReplies((value) => {
                if (value) voice.dismissLive();
                return !value;
              }),
              divider: true,
            },
          ]}
        />
        </div>
        {busy && !recording && !error && (
          <p className="px-4 pb-3 text-sm text-[var(--sp-ink-soft)]" role="status">Working…</p>
        )}
        {error && <p className="px-4 pb-3 text-sm font-medium text-red-600">{error}</p>}
        {cameraOpen && <CameraCapture close={() => setCameraOpen(false)} onUse={(photo) => void sendPhoto(photo)} />}
      </section>
      {historyOpen && (
        <button type="button" aria-label="Close chat history" className="absolute inset-0 z-10 bg-black/30" onClick={() => setHistoryOpen(false)} />
      )}
      {historyPanel}
      {pendingDelete && (
        <ChatDialog title="Delete chat" close={() => setPendingDelete(null)}>
          <p className="text-sm text-[var(--sp-ink)]">Delete “{pendingDelete.title}”? This removes it from this browser.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setPendingDelete(null)} className="rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm font-semibold text-[var(--sp-ink)]">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                removeChat(pendingDelete.id);
                setPendingDelete(null);
              }}
              className="rounded-xl bg-red-600 px-3 py-2 text-sm font-semibold text-white"
            >
              Delete this chat
            </button>
          </div>
        </ChatDialog>
      )}
      {pendingClearAll && (
        <ChatDialog title="Clear all chat history" close={() => setPendingClearAll(false)}>
          <p className="text-sm text-[var(--sp-ink)]">
            Remove every saved Ava chat from this browser? This cannot be undone.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setPendingClearAll(false)} className="rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm font-semibold text-[var(--sp-ink)]">
              Cancel
            </button>
            <button type="button" onClick={clearAllChats} className="rounded-xl bg-red-600 px-3 py-2 text-sm font-semibold text-white">
              Clear all
            </button>
          </div>
        </ChatDialog>
      )}
    </div>
  );
};

export default StudentAva;
