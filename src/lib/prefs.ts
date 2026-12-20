// Small, dependency-free helpers for accessibility preferences, judge deep links,
// conversation persistence and upload pre-validation. Kept pure so they are unit-testable.

export type FontScale = "S" | "M" | "L" | "XL";
export type Theme = "light" | "dark";
export type TabId = "live" | "judge" | "phrases";

export const PREF_KEYS = {
  theme: "signbridge.theme",
  fontScale: "signbridge.fontScale",
  guideHidden: "signbridge.guideHidden",
  timeline: "signbridge.timeline.v1",
} as const;

export function isFontScale(v: unknown): v is FontScale {
  return v === "S" || v === "M" || v === "L" || v === "XL";
}

export function isTheme(v: unknown): v is Theme {
  return v === "light" || v === "dark";
}

export function isTabId(v: unknown): v is TabId {
  return v === "live" || v === "judge" || v === "phrases";
}

/** Resolve the initial tab from a URL query such as ?mode=judge (also accepts ?tab=). */
export function tabFromSearch(search: string): TabId | null {
  try {
    const p = new URLSearchParams(search);
    const raw = (p.get("mode") || p.get("tab") || "").toLowerCase().trim();
    if (raw === "try" || raw === "instant-try") return "judge";
    if (raw === "phrase" || raw === "quick-phrases") return "phrases";
    if (raw === "desk") return "live";
    return isTabId(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function searchForTab(tab: TabId): string {
  return tab === "live" ? "" : "?mode=" + tab;
}

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
const VIDEO_EXT = /\.(mp4|m4v|webm|mov|mkv|avi)$/i;

export interface UploadLike {
  name: string;
  size: number;
  type: string;
}

/** Returns a human-readable error, or null when the file looks like a usable video. */
export function validateVideoUpload(file: UploadLike): string | null {
  if (!file || file.size === 0) {
    return "That file is empty. Please choose an ASL video (.mp4, .webm or .mov).";
  }
  const looksVideo = file.type.startsWith("video/") || VIDEO_EXT.test(file.name);
  if (!looksVideo) {
    return '"' + file.name + '" is not a video file. Please upload an ASL clip in .mp4, .webm or .mov format.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return "That video is " + mb + " MB. Please upload a clip under 100 MB (a short front-desk exchange is ideal).";
  }
  return null;
}

export interface StoredEntryLike {
  id: string;
  speaker: string;
  modality: string;
  text: string;
  timestamp: string;
  offsetSec: number;
}

const SPEAKERS = new Set(["visitor", "staff"]);
const MODALITIES = new Set(["asl-live", "asl-video", "speech-live", "avatar-live", "avatar-clip"]);

/** Parse persisted timeline JSON defensively; drops malformed rows instead of throwing. */
export function parseStoredTimeline<T extends StoredEntryLike>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(
      (e) =>
        e &&
        typeof e === "object" &&
        typeof e.id === "string" &&
        typeof e.text === "string" &&
        typeof e.timestamp === "string" &&
        typeof e.offsetSec === "number" &&
        SPEAKERS.has(e.speaker) &&
        MODALITIES.has(e.modality)
    ) as T[];
  } catch {
    return [];
  }
}

export function safeStorageGet(kind: "local" | "session", key: string): string | null {
  try {
    const s = kind === "local" ? window.localStorage : window.sessionStorage;
    return s.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(kind: "local" | "session", key: string, value: string | null): void {
  try {
    const s = kind === "local" ? window.localStorage : window.sessionStorage;
    if (value === null) s.removeItem(key);
    else s.setItem(key, value);
  } catch {
    // Storage may be blocked (private mode / embedded judges' browsers); preferences just won't persist.
  }
}
