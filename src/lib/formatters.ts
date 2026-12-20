export interface TranscriptSegment {
  id?: string;
  start: number;
  end: number;
  text: string;
  status?: "tentative" | "finalizing" | "final";
}

export interface ConversationEntry {
  id: string;
  speaker: "visitor" | "staff";
  modality: "asl-live" | "asl-video" | "speech-live" | "avatar-live" | "avatar-clip";
  text: string;
  originalText?: string;
  corrected?: boolean;
  feedbackId?: string;
  segmentId?: string;
  model?: string;
  confidence?: number;
  avatarUrl?: string;
  timestamp: string;
  offsetSec: number;
}

export interface QuickPhrase {
  id: string;
  category: "Check-in" | "Medical" | "Directions" | "Reassurance";
  label: string;
  text: string;
}

export const FRONT_DESK_QUICK_PHRASES: QuickPhrase[] = [
  {
    id: "welcome",
    category: "Check-in",
    label: "Welcome & Assist",
    text: "Welcome to the front desk. How can I help you today?",
  },
  {
    id: "id-card",
    category: "Check-in",
    label: "Name & ID",
    text: "May I please see your photo ID and insurance card to check you in?",
  },
  {
    id: "wait-time",
    category: "Reassurance",
    label: "10-Minute Wait",
    text: "You are checked in. Please have a seat, and the nurse will call you in about ten minutes.",
  },
  {
    id: "symptoms",
    category: "Medical",
    label: "Reason for Visit",
    text: "Are you here for a routine appointment, or are you experiencing any pain or symptoms today?",
  },
  {
    id: "directions",
    category: "Directions",
    label: "Room 204",
    text: "Take the elevator to the second floor, turn right, and Room 204 is the second door on your left.",
  },
  {
    id: "repeat",
    category: "Reassurance",
    label: "Slow Down / Clarify",
    text: "Thank you for your patience. Could you please sign that one more time so I make sure I understand clearly?",
  },
];

export const IRIS_MODELS = [
  { id: "iris.5.glimpse", label: "IRIS 5 Glimpse", desc: "Fastest · Ultra-low latency" },
  { id: "iris.5.glance", label: "IRIS 5 Glance", desc: "Balanced · Recommended default" },
  { id: "iris.5.view", label: "IRIS 5 View", desc: "High accuracy · Complex signing" },
  { id: "iris.5.gaze", label: "IRIS 5 Gaze", desc: "Maximum accuracy · Long-form" },
] as const;

export const AVATAR_OPTIONS = [
  { id: "default-female", label: "Default Female (v2-subject-2)" },
  { id: "default-male", label: "Default Male (v2-subject-1)" },
  { id: "v2-subject-3", label: "Signer 3 (v2-subject-3)" },
] as const;

export function canUseContinuousMode(model: string): boolean {
  return model === "iris.5.glance" || model === "iris.5.view" || model === "iris.5.gaze";
}

function pad(n: number, width = 2): string {
  return String(Math.floor(Math.max(0, n))).padStart(width, "0");
}

export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function formatVttTimestamp(seconds: number): string {
  return formatSrtTimestamp(seconds).replace(",", ".");
}

export function exportSegmentsToSrt(segments: TranscriptSegment[]): string {
  return segments
    .filter((s) => s.text.trim().length > 0)
    .map((seg, idx) => {
      const start = formatSrtTimestamp(seg.start);
      const end = formatSrtTimestamp(Math.max(seg.end, seg.start + 0.5));
      return `${idx + 1}\n${start} --> ${end}\n${seg.text.trim()}`;
    })
    .join("\n\n");
}

export function exportSegmentsToVtt(segments: TranscriptSegment[]): string {
  const body = segments
    .filter((s) => s.text.trim().length > 0)
    .map((seg) => {
      const start = formatVttTimestamp(seg.start);
      const end = formatVttTimestamp(Math.max(seg.end, seg.start + 0.5));
      return `${start} --> ${end}\n${seg.text.trim()}`;
    })
    .join("\n\n");
  return body ? `WEBVTT\n\n${body}` : "WEBVTT\n";
}

export function exportConversationToSrt(entries: ConversationEntry[]): string {
  const segments: TranscriptSegment[] = entries.map((e, i) => ({
    start: e.offsetSec ?? i * 4,
    end: (e.offsetSec ?? i * 4) + 3.5,
    text: `[${e.speaker === "visitor" ? "Deaf Visitor (ASL)" : "Front-Desk Staff"}] ${e.text}`,
  }));
  return exportSegmentsToSrt(segments);
}

export function exportConversationToVtt(entries: ConversationEntry[]): string {
  const segments: TranscriptSegment[] = entries.map((e, i) => ({
    start: e.offsetSec ?? i * 4,
    end: (e.offsetSec ?? i * 4) + 3.5,
    text: `[${e.speaker === "visitor" ? "Deaf Visitor (ASL)" : "Front-Desk Staff"}] ${e.text}`,
  }));
  return exportSegmentsToVtt(segments);
}

export function exportConversationToTxt(entries: ConversationEntry[]): string {
  const header = [
    "SignBridge Desk — Accessible Two-Way ASL Conversation Transcript",
    "Powered by Sign-Speak IRIS 5 API",
    `Exported: ${new Date().toISOString()}`,
    "------------------------------------------------------------",
  ];
  const lines = entries.map((e) => {
    const role = e.speaker === "visitor" ? "DEAF VISITOR (ASL)" : "FRONT-DESK STAFF";
    const meta = [e.model, e.corrected ? "corrected" : null].filter(Boolean).join(", ");
    return `[${e.timestamp}] ${role}${meta ? ` (${meta})` : ""}: ${e.text}`;
  });
  return [...header, ...lines].join("\n");
}

export interface IceCandidateLike {
  candidate?: string;
  sdpMid?: string | null;
}

export function buildIceTrickleFragment(
  candidates: Array<IceCandidateLike | null>,
  midToKind: (mid: string) => string
): string {
  const byMid = new Map<string, string[]>();
  let done = false;
  for (const c of candidates) {
    if (!c || !c.candidate) {
      done = true;
      continue;
    }
    const mid = c.sdpMid ?? "0";
    if (!byMid.has(mid)) byMid.set(mid, []);
    byMid.get(mid)!.push(`a=${c.candidate}`);
  }
  const lines: string[] = [];
  for (const [mid, list] of byMid) {
    const kind = midToKind(mid) || "audio";
    lines.push(`m=${kind} 9 UDP/TLS/RTP/SAVPF 0`, `a=mid:${mid}`, ...list);
  }
  if (done) lines.push("a=end-of-candidates");
  return lines.length ? lines.join("\r\n") + "\r\n" : "";
}

export interface RealtimeState {
  phase: "idle" | "connecting" | "waiting" | "admitted" | "signing" | "ended" | "error";
  queuePosition: number | null;
  sessionId: string | null;
  liveCaption: string;
  liveSegments: TranscriptSegment[];
  avatarSigningText: string | null;
  asrMuted: boolean;
  lastError: string | null;
}

export const INITIAL_REALTIME_STATE: RealtimeState = {
  phase: "idle",
  queuePosition: null,
  sessionId: null,
  liveCaption: "",
  liveSegments: [],
  avatarSigningText: null,
  asrMuted: false,
  lastError: null,
};

export function reduceRealtimeEvent(
  state: RealtimeState,
  event: Record<string, unknown>
): RealtimeState {
  const type = typeof event.type === "string" ? event.type : "";
  switch (type) {
    case "session.created": {
      const session = event.session as Record<string, unknown> | undefined;
      return {
        ...state,
        phase: "waiting",
        sessionId: typeof session?.id === "string" ? session.id : state.sessionId,
        lastError: null,
      };
    }
    case "session.waiting":
      return {
        ...state,
        phase: "waiting",
        queuePosition: typeof event.queue_position === "number" ? event.queue_position : null,
      };
    case "session.admitted": {
      const session = event.session as Record<string, unknown> | undefined;
      return {
        ...state,
        phase: "admitted",
        queuePosition: null,
        sessionId: typeof session?.id === "string" ? session.id : state.sessionId,
        lastError: null,
      };
    }
    case "slr.started":
      return { ...state, phase: "signing", liveCaption: "", liveSegments: [], lastError: null };
    case "slr.stopped":
      return { ...state, phase: state.phase === "signing" ? "admitted" : state.phase };
    case "slr.transcript.delta":
      return {
        ...state,
        liveCaption: typeof event.text === "string" ? event.text : state.liveCaption,
        liveSegments: Array.isArray(event.segments)
          ? (event.segments as TranscriptSegment[])
          : state.liveSegments,
      };
    case "slr.transcript.done":
      return {
        ...state,
        phase: "admitted",
        liveCaption: typeof event.text === "string" ? event.text : state.liveCaption,
        liveSegments: Array.isArray(event.segments)
          ? (event.segments as TranscriptSegment[])
          : state.liveSegments,
      };
    case "slg.render.started":
      return {
        ...state,
        avatarSigningText: typeof event.text === "string" ? event.text : "Signing response...",
      };
    case "slg.render.done":
    case "slg.canceled":
      return { ...state, avatarSigningText: null };
    case "asr.muted":
      return { ...state, asrMuted: true };
    case "asr.unmuted":
      return { ...state, asrMuted: false };
    case "session.ended":
      return { ...state, phase: "ended", avatarSigningText: null };
    case "error": {
      const errObj = event.error as Record<string, unknown> | undefined;
      const msg =
        typeof errObj?.message === "string"
          ? errObj.message
          : typeof event.message === "string"
          ? event.message
          : "Real-time session error";
      return {
        ...state,
        phase: event.fatal ? "error" : state.phase,
        lastError: msg,
      };
    }
    default:
      return state;
  }
}
