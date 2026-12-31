import React, { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Camera, Check, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import {
  deleteStudentAvatar,
  clearStudentAvaMemories,
  deleteStudentAvaMemory,
  fetchBlockedUsers,
  fetchStudentAvatarBlob,
  fetchStudentSettings,
  fetchStudentAvaMemoryProfile,
  fetchStudentAvaRecommendations,
  unblockStudentUser,
  updateStudentSettings,
  updateStudentAvaMemory,
  uploadStudentAvatar,
} from "../../../api/student";
import type { StudentAvaMemoryProfile, StudentAvaRecommendation } from "../../../api/student";
import { useStudentSession } from "../session";
import type { StudentAvaMemorySettings, StudentBlockedUser, StudentPrivacySettings, StudentSettingsData } from "../types";
import { initials } from "../ui/format";
import { card } from "../ui/tokens";

const PRIVACY_ITEMS: Array<{
  key: keyof StudentPrivacySettings;
  label: string;
  hint: string;
}> = [
  {
    key: "show_institution",
    label: "Show college / institution",
    hint: "Display your institution name on your public classmate card.",
  },
  {
    key: "show_course_year",
    label: "Show course & year",
    hint: "Display your program and year in community rooms.",
  },
  {
    key: "show_interests",
    label: "Show academic interests",
    hint: "Let classmates see your academic interest tags.",
  },
  {
    key: "allow_direct_messages",
    label: "Allow direct messages",
    hint: "Let other students start 1-to-1 study chats with you.",
  },
];

const DEFAULT_PRIVACY: StudentPrivacySettings = {
  show_institution: true,
  show_course_year: true,
  show_interests: true,
  allow_direct_messages: true,
};
const DEFAULT_AVA_MEMORY: StudentAvaMemorySettings = {
  enabled: true,
  activity_enabled: true,
  auto_extract: true,
  extraction_ready: false,
};

function apiDetail(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  return typeof detail === "string" && detail.trim() ? detail : fallback;
}

const StudentSettings: React.FC = () => {
  const { profile, loading, refreshProfile } = useStudentSession();
  const [settings, setSettings] = useState<StudentSettingsData | null>(null);
  const [fullName, setFullName] = useState("");
  const [institution, setInstitution] = useState("");
  const [courseYear, setCourseYear] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [newInterest, setNewInterest] = useState("");
  const [privacy, setPrivacy] = useState<StudentPrivacySettings>(DEFAULT_PRIVACY);
  const [avaMemory, setAvaMemory] = useState<StudentAvaMemorySettings>(DEFAULT_AVA_MEMORY);
  const [memoryProfile, setMemoryProfile] = useState<StudentAvaMemoryProfile | null>(null);
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState<string | null>(null);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [blockedUsers, setBlockedUsers] = useState<StudentBlockedUser[]>([]);
  const [unblockBusyId, setUnblockBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [memoryRefreshing, setMemoryRefreshing] = useState(false);
  const [memoryRefreshError, setMemoryRefreshError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadAvatar = async (hasAvatar: boolean) => {
    if (!hasAvatar) {
      setAvatarSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    try {
      const blob = await fetchStudentAvatarBlob();
      const nextUrl = URL.createObjectURL(blob);
      setAvatarSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    } catch {
      // Keep initials fallback if avatar cannot be fetched
    }
  };

  const profileId = profile?.id ?? null;

  const [recommendations, setRecommendations] = useState<StudentAvaRecommendation[]>([]);
  const refreshMemoryProfile = useCallback(async (isManual = false) => {
    setMemoryRefreshing(true);
    if (isManual) setMemoryRefreshError(null);
    try {
      const [profile, recs] = await Promise.all([
        fetchStudentAvaMemoryProfile(),
        fetchStudentAvaRecommendations().catch(() => [] as StudentAvaRecommendation[]),
      ]);
      setMemoryProfile(profile);
      setRecommendations(recs);
    } catch (err) {
      if (isManual) setMemoryRefreshError(apiDetail(err, "Could not refresh AVA memories."));
      else setMemoryProfile(null);
    } finally {
      setMemoryRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!profileId) return;
    let active = true;
    fetchStudentSettings()
      .then((data) => {
        if (!active) return;
        setSettings(data);
        setFullName(data.full_name);
        setInstitution(data.institution);
        setCourseYear(data.course_year);
        setEmail(data.email ?? "");
        setPhone(data.phone_e164 ?? "");
        setInterests(data.interests ?? []);
        setPrivacy(data.privacy ?? DEFAULT_PRIVACY);
        setAvaMemory(data.ava_memory ?? DEFAULT_AVA_MEMORY);
        void loadAvatar(data.has_avatar);
      })
      .catch(() => {
        if (active && profile) {
          setFullName(profile.full_name);
          setInstitution(profile.institution);
          setCourseYear(profile.course_year);
          setInterests(profile.interests ?? []);
        }
      });
    void refreshMemoryProfile(false);
    return () => {
      active = false;
      setAvatarSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [profileId, refreshMemoryProfile]);

  useEffect(() => {
    if (!profileId) return;
    const loadBlocks = () => {
      fetchBlockedUsers()
        .then(setBlockedUsers)
        .catch(() => {});
    };
    loadBlocks();
    window.addEventListener("dkai:social-refresh", loadBlocks);
    return () => window.removeEventListener("dkai:social-refresh", loadBlocks);
  }, [profileId]);

  const handleUnblock = async (userId: string) => {
    if (unblockBusyId) return;
    setUnblockBusyId(userId);
    try {
      await unblockStudentUser(userId);
      setBlockedUsers((prev) => prev.filter((item) => item.user_id !== userId));
      window.dispatchEvent(new Event("dkai:social-refresh"));
    } finally {
      setUnblockBusyId(null);
    }
  };

  if (loading) {
    return <p className="text-sm text-[var(--sp-ink-soft)]">Loading your profile…</p>;
  }
  if (!profile) {
    return <p className="text-sm text-[var(--sp-ink-soft)]">We could not load your student profile.</p>;
  }

  const applySettingsResponse = async (data: StudentSettingsData) => {
    setSettings(data);
    setFullName(data.full_name);
    setInstitution(data.institution);
    setCourseYear(data.course_year);
    setEmail(data.email ?? "");
    setPhone(data.phone_e164 ?? "");
    setInterests(data.interests ?? []);
    setPrivacy(data.privacy ?? DEFAULT_PRIVACY);
    setAvaMemory(data.ava_memory ?? DEFAULT_AVA_MEMORY);
    await refreshProfile();
  };

  const saveProfileAndContact = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateStudentSettings({
        full_name: fullName,
        institution,
        course_year: courseYear,
        email: email.trim() ? email : undefined,
        phone_e164: phone,
        interests,
      });
      await applySettingsResponse(updated);
      setNotice("Profile and contact details saved.");
    } catch (err) {
      setError(apiDetail(err, "Could not save your profile changes."));
    } finally {
      setSaving(false);
    }
  };

  const persistInterests = async (next: string[]) => {
    const previous = interests;
    setInterests(next);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateStudentSettings({ interests: next });
      await applySettingsResponse(updated);
    } catch (err) {
      setInterests(previous);
      setError(apiDetail(err, "Could not update academic interests."));
    }
  };

  const addInterest = () => {
    const trimmed = newInterest.trim();
    if (!trimmed) return;
    if (interests.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setNewInterest("");
      return;
    }
    setNewInterest("");
    void persistInterests([...interests, trimmed]);
  };

  const removeInterest = (target: string) => {
    void persistInterests(interests.filter((item) => item !== target));
  };

  const togglePrivacy = async (key: keyof StudentPrivacySettings) => {
    if (privacyBusy) return;
    const previous = privacy;
    const next = { ...privacy, [key]: !privacy[key] };
    setPrivacy(next);
    setPrivacyBusy(key);
    setPrivacyError(null);
    try {
      const updated = await updateStudentSettings({ privacy: next });
      setSettings(updated);
      setPrivacy(updated.privacy ?? next);
      await refreshProfile();
    } catch (err) {
      setPrivacy(previous);
      setPrivacyError(apiDetail(err, "Could not update privacy setting."));
    } finally {
      setPrivacyBusy(null);
    }
  };

  const toggleAvaMemory = async (key: "enabled" | "activity_enabled" | "auto_extract") => {
    if (privacyBusy) return;
    const previous = avaMemory;
    const next = { ...avaMemory, [key]: !avaMemory[key] };
    setAvaMemory(next);
    setPrivacyBusy(`ava-${key}`);
    setPrivacyError(null);
    try {
      const updated = await updateStudentSettings({ ava_memory: next });
      setSettings(updated);
      setAvaMemory(updated.ava_memory ?? next);
    } catch (err) {
      setAvaMemory(previous);
      setPrivacyError(apiDetail(err, "Could not update AVA memory setting."));
    } finally {
      setPrivacyBusy(null);
    }
  };

  const onAvatarSelected = async (file: File | null) => {
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await uploadStudentAvatar(file);
      await applySettingsResponse(updated);
      await loadAvatar(updated.has_avatar);
      setNotice("Profile photo updated.");
    } catch (err) {
      setError(apiDetail(err, "Could not upload profile photo."));
    } finally {
      setAvatarBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onAvatarRemoved = async () => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await deleteStudentAvatar();
      await applySettingsResponse(updated);
      await loadAvatar(false);
      setNotice("Profile photo removed.");
    } catch (err) {
      setError(apiDetail(err, "Could not remove profile photo."));
    } finally {
      setAvatarBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className={`${card} p-5 sm:p-6`}>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--sp-action)]">Settings</p>
        <h1 className="mt-2 text-2xl font-semibold text-[var(--sp-ink)]">Student profile</h1>

        <div className="mt-5 flex flex-wrap items-center gap-4">
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt={fullName || profile.full_name}
              className="h-16 w-16 rounded-2xl border border-[var(--sp-line)] object-cover"
            />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--sp-action)] text-lg font-bold text-white">
              {initials(fullName || profile.full_name)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-lg font-semibold text-[var(--sp-ink)]">{fullName || profile.full_name}</p>
            <p className="text-sm text-[var(--sp-ink-soft)]">
              {profile.course_year} · {profile.institution}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--sp-ink)] hover:bg-[var(--sp-bg)] disabled:opacity-50"
              >
                <Camera size={14} />
                <span>{avatarSrc ? "Change photo" : "Add photo"}</span>
              </button>
              {settings?.has_avatar && (
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={onAvatarRemoved}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  <span>Remove photo</span>
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void onAvatarSelected(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
        </div>

        <form onSubmit={saveProfileAndContact} className="mt-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-[var(--sp-ink)] sm:col-span-2">
              Full name
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                minLength={2}
                maxLength={200}
                required
                className="mt-1.5 w-full rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-action)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--sp-ink)]">
              University / college
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                minLength={2}
                maxLength={200}
                required
                className="mt-1.5 w-full rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-action)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--sp-ink)]">
              Course &amp; year
              <input
                type="text"
                value={courseYear}
                onChange={(e) => setCourseYear(e.target.value)}
                minLength={2}
                maxLength={120}
                required
                placeholder="e.g. MBBS, Year 2"
                className="mt-1.5 w-full rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-action)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--sp-ink)]">
              Email address
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@college.edu"
                className="mt-1.5 w-full rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-action)]"
              />
            </label>
            <label className="block text-sm font-semibold text-[var(--sp-ink)]">
              Phone number
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                className="mt-1.5 w-full rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-action)]"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || fullName.trim().length < 2}
              className="rounded-xl bg-[var(--sp-action)] px-4 py-2 text-sm font-semibold text-[var(--sp-action-ink)] disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
            {notice && <span className="text-sm font-medium text-emerald-700">{notice}</span>}
            {error && <span className="text-sm font-medium text-red-700">{error}</span>}
          </div>
        </form>

        <div className="mt-7 border-t border-[var(--sp-line)] pt-5">
          <h2 className="text-sm font-semibold text-[var(--sp-ink)]">Academic interests</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {interests.map((interest) => (
              <li
                key={interest}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sp-action-soft)] px-3 py-1 text-sm font-medium text-[var(--sp-action-soft-ink)]"
              >
                <span>{interest}</span>
                <button
                  type="button"
                  aria-label={`Remove ${interest}`}
                  onClick={() => removeInterest(interest)}
                  className="rounded-full p-0.5 hover:bg-white/60"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              value={newInterest}
              onChange={(e) => setNewInterest(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addInterest();
                }
              }}
              placeholder="Add an academic interest (e.g. Cardiology)"
              maxLength={60}
              className="min-w-0 flex-1 rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm text-[var(--sp-ink)] outline-none focus:border-[var(--sp-action)]"
            />
            <button
              type="button"
              disabled={!newInterest.trim()}
              onClick={addInterest}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-2 text-sm font-semibold text-[var(--sp-ink)] hover:bg-[var(--sp-bg)] disabled:opacity-50"
            >
              <Plus size={15} />
              <span>Add</span>
            </button>
          </div>
        </div>
      </section>

      <section className={`${card} p-5 sm:p-6`}>
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-[var(--sp-action-soft)] p-2 text-[var(--sp-action)]">
            <ShieldCheck size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-[var(--sp-ink)]">AVA memory</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--sp-ink-soft)]">
              Conversation turns remain saved for chat history. These controls decide whether AVA recalls long-term memories and learning activity when answering.
            </p>
            <div className="mt-4 divide-y divide-[var(--sp-line)] rounded-xl border border-[var(--sp-line)] bg-[var(--sp-bg)]">
              {[
                { key: "enabled" as const, label: "Use long-term memory", hint: "Recall explicit preferences, goals, and facts across chats." },
                { key: "activity_enabled" as const, label: "Use study activity", hint: "Learn from quizzes, cases, research, documents, and anatomy activity." },
                { key: "auto_extract" as const, label: "LLM memory extraction (optional)", hint: avaMemory.extraction_ready ? "Also use the model to extract goals and preferences from chat." : "Pattern-based saving still works when long-term memory is on. LLM extraction needs AVA_AUTO_MEMORY_EXTRACTION on the server and a passing accuracy evaluation." },
              ].map((item) => {
                const enabled = avaMemory[item.key];
                const disabled = privacyBusy === `ava-${item.key}` || (item.key === "auto_extract" && !avaMemory.extraction_ready);
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    disabled={disabled}
                    onClick={() => void toggleAvaMemory(item.key)}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-[var(--sp-surface)] disabled:opacity-60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--sp-ink)]">{item.label}</p>
                      <p className="text-xs text-[var(--sp-ink-soft)]">{item.hint}</p>
                    </div>
                    <span className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 ${enabled ? "bg-[var(--sp-action)]" : "bg-gray-300 dark:bg-gray-700"}`}>
                      <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-5" : "translate-x-0"}`} />
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => void clearStudentAvaMemories().then((count) => { setNotice(`Cleared ${count} saved AVA memor${count === 1 ? "y" : "ies"}.`); void refreshMemoryProfile(); }).catch((err) => setPrivacyError(apiDetail(err, "Could not clear AVA memories.")))}
              className="mt-3 rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
            >
              Clear saved AVA memories
            </button>

            <div className="mt-5 border-t border-[var(--sp-line)] pt-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--sp-ink)]">What AVA remembers about me</h3>
                  <p className="text-xs text-[var(--sp-ink-soft)]">{memoryProfile?.total ?? 0} active memories. You can correct or delete every insight.</p>
                </div>
                <button
                  type="button"
                  disabled={memoryRefreshing}
                  onClick={() => void refreshMemoryProfile(true)}
                  className="text-xs font-semibold text-[var(--sp-action)] disabled:opacity-50"
                >
                  {memoryRefreshing ? "Refreshing…" : "Refresh"}
                </button>
              </div>
              {memoryRefreshError && (
                <p className="mt-2 text-xs font-medium text-red-700">{memoryRefreshError}</p>
              )}
              {memoryProfile && (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {Object.entries(memoryProfile.by_layer).map(([layer, count]) => (
                      <div key={layer} className="rounded-lg border border-[var(--sp-line)] bg-[var(--sp-bg)] px-3 py-2">
                        <p className="text-[11px] capitalize text-[var(--sp-ink-soft)]">{layer}</p>
                        <p className="text-lg font-semibold text-[var(--sp-ink)]">{count}</p>
                      </div>
                    ))}
                  </div>
                  {(memoryProfile.strengths.length > 0 || memoryProfile.weaknesses.length > 0) && (
                    <div className="mt-3 rounded-xl border border-[var(--sp-line)] p-3 text-xs">
                      {memoryProfile.strengths.length > 0 && <p><span className="font-semibold text-emerald-700">Strengths:</span> {memoryProfile.strengths.map((item) => item.topic).join(", ")}</p>}
                      {memoryProfile.weaknesses.length > 0 && <p className="mt-1"><span className="font-semibold text-amber-700">Needs revision:</span> {memoryProfile.weaknesses.map((item) => item.topic).join(", ")}</p>}
                    </div>
                  )}
                  {recommendations.length > 0 && (
                    <div className="mt-3 rounded-xl border border-[var(--sp-line)] p-3 text-xs">
                      <p className="font-semibold text-[var(--sp-ink)]">Recommended next</p>
                      {recommendations.map((item) => (
                        <div key={item.topic} className="mt-2">
                          <p className="text-[var(--sp-ink)]">{item.topic}: {item.reason}</p>
                          <p className="text-[var(--sp-ink-soft)]">Ask AVA “{item.revision_prompt}”{item.materials.length > 0 && ` · Review: ${item.materials.map((m) => m.title).join(", ")}`}</p>
                          {item.references.map((ref) => ref.url && <a key={ref.url} href={ref.url} target="_blank" rel="noreferrer" className="block text-[var(--sp-action)]">{ref.title}</a>)}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 max-h-96 space-y-2 overflow-y-auto">
                    {memoryProfile.memories.map((memory) => (
                      <div key={memory.id} className="rounded-xl border border-[var(--sp-line)] bg-[var(--sp-bg)] p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--sp-action)]">{memory.layer} · {memory.kind.replaceAll("_", " ")}</p>
                            <p className="mt-1 text-sm font-semibold text-[var(--sp-ink)]">{memory.subject}</p>
                            <p className="text-xs text-[var(--sp-ink-soft)]">{memory.content.value}</p>
                            <p className="mt-1 text-[10px] text-[var(--sp-ink-soft)]">From {memory.source} · confidence {Math.round(memory.confidence * 100)}%</p>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <button type="button" title="Correct memory" onClick={() => {
                              const value = window.prompt("Correct what AVA remembers", memory.content.value);
                              if (value?.trim() && value.trim() !== memory.content.value) void updateStudentAvaMemory(memory.id, { value: value.trim() }).then(() => refreshMemoryProfile());
                            }} className="rounded-lg p-1.5 text-[var(--sp-ink-soft)] hover:bg-[var(--sp-surface)]"><Pencil size={14} /></button>
                            <button type="button" title="Mark useful" onClick={() => void updateStudentAvaMemory(memory.id, { feedback: "useful" }).then(() => refreshMemoryProfile())} className={`rounded-lg p-1.5 hover:bg-[var(--sp-surface)] ${memory.feedback === "useful" ? "text-emerald-600" : "text-[var(--sp-ink-soft)]"}`}><Check size={14} /></button>
                            <button type="button" title="Mark incorrect (AVA stops using it)" onClick={() => void updateStudentAvaMemory(memory.id, { feedback: "incorrect" }).then(() => refreshMemoryProfile())} className={`rounded-lg p-1.5 hover:bg-[var(--sp-surface)] ${memory.feedback === "incorrect" ? "text-red-600" : "text-[var(--sp-ink-soft)]"}`}><X size={14} /></button>
                            <button type="button" title="Delete memory" onClick={() => void deleteStudentAvaMemory(memory.id).then(() => refreshMemoryProfile())} className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"><Trash2 size={14} /></button>
                          </div>
                        </div>
                      </div>
                    ))}
                    {!memoryProfile.memories.length && <p className="py-4 text-center text-xs text-[var(--sp-ink-soft)]">AVA has not saved any long-term insights yet.</p>}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className={`${card} p-5 sm:p-6`}>
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-[var(--sp-action-soft)] p-2 text-[var(--sp-action)]">
            <ShieldCheck size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-[var(--sp-ink)]">Privacy</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--sp-ink-soft)]">
              Email and phone stay on your account and are always hidden from classmates. Choose what
              appears on your academic profile card below.
            </p>
            {privacyError && (
              <p className="mt-2 text-sm font-medium text-red-700">{privacyError}</p>
            )}
            <div className="mt-4 divide-y divide-[var(--sp-line)] rounded-xl border border-[var(--sp-line)] bg-[var(--sp-bg)]">
              {PRIVACY_ITEMS.map((item) => {
                const enabled = privacy[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    disabled={privacyBusy === item.key}
                    onClick={() => void togglePrivacy(item.key)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--sp-surface)] disabled:opacity-60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--sp-ink)]">{item.label}</p>
                      <p className="text-xs text-[var(--sp-ink-soft)]">{item.hint}</p>
                    </div>
                    <span
                      className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                        enabled ? "bg-[var(--sp-action)]" : "bg-gray-300 dark:bg-gray-700"
                      }`}
                    >
                      <span
                        className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                          enabled ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className={`${card} p-5 sm:p-6`}>
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-[var(--sp-action-soft)] p-2 text-[var(--sp-action)]">
            <Ban size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-[var(--sp-ink)]">Blocked users</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--sp-ink-soft)]">
              Blocked students are hidden from your Communities feed and cannot message you in Personal Chats.
            </p>
            {blockedUsers.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed border-[var(--sp-line)] bg-[var(--sp-bg)] p-4 text-sm text-[var(--sp-ink-soft)]">
                You have not blocked any users.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--sp-line)] rounded-xl border border-[var(--sp-line)] bg-[var(--sp-bg)]">
                {blockedUsers.map((item) => (
                  <li key={item.user_id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--sp-action-soft)] text-xs font-bold text-[var(--sp-action-soft-ink)]">
                        {initials(item.full_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--sp-ink)]">{item.full_name}</p>
                        <p className="truncate text-xs text-[var(--sp-ink-soft)]">
                          {item.course_year}
                          {item.institution ? ` · ${item.institution}` : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={unblockBusyId === item.user_id}
                      onClick={() => void handleUnblock(item.user_id)}
                      className="shrink-0 rounded-lg border border-[var(--sp-line)] bg-[var(--sp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--sp-ink)] hover:bg-[var(--sp-action-soft)] disabled:opacity-50"
                    >
                      {unblockBusyId === item.user_id ? "Unblocking…" : "Unblock"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

export default StudentSettings;
