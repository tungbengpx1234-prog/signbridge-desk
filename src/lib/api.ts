import type { TranscriptSegment } from "./formatters";

export interface TelemetryRecord {
  id: string;
  timestamp: string;
  method: string;
  endpoint: string;
  status: number;
  latencyMs: number;
  resourceId?: string;
  model?: string;
}

type TelemetryListener = (rec: TelemetryRecord) => void;
const listeners = new Set<TelemetryListener>();

export function subscribeTelemetry(fn: TelemetryListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emitTelemetry(rec: TelemetryRecord) {
  for (const fn of listeners) fn(rec);
}

async function trackedJson<T>(
  method: string,
  path: string,
  body?: unknown
): Promise<T> {
  const started = performance.now();
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as Record<string, unknown>;
  const latencyMs = Number(res.headers.get("X-Telemetry-Latency-Ms")) || Math.round(performance.now() - started);
  const endpoint = res.headers.get("X-Sign-Speak-Endpoint") || `${method} ${path}`;
  emitTelemetry({
    id: crypto.randomUUID(),
    timestamp: new Date().toLocaleTimeString(),
    method,
    endpoint,
    status: res.status,
    latencyMs,
    resourceId: typeof data?.id === "string" ? data.id : undefined,
    model: typeof data?.model === "string" ? data.model : undefined,
  });
  if (!res.ok) {
    const errObj = data?.error as Record<string, unknown> | undefined;
    throw new Error(
      typeof errObj?.message === "string" ? errObj.message : `API error (${res.status})`
    );
  }
  return data as T;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  apiConfigured: boolean;
  baseUrl: string;
  sampleVideoUrl: string;
  timestamp: string;
}

export interface UsageResponse {
  object: string;
  data?: Array<{
    credits?: number;
    input_seconds?: number;
    requests?: number;
  }>;
  quota?: {
    input_seconds?: { limit_seconds?: number; used_seconds?: number };
    period?: string;
  };
}

export interface TranslationJob {
  id: string;
  status: "queued" | "processing" | "completed" | "failed" | "canceled";
  model: string;
  text?: string;
  segments?: TranscriptSegment[];
  confidence?: number;
  error?: { message?: string } | null;
}

export interface GenerationJob {
  id: string;
  status: "queued" | "processing" | "completed" | "failed" | "canceled";
  model: string;
  avatar?: string;
  output?: {
    url: string;
    duration_sec?: number;
    mime_type?: string;
    file_id?: string;
  } | null;
  error?: { message?: string } | null;
}

export interface RealtimeSecretResponse {
  id: string;
  client_secret: { value: string; expires_at: number };
  session: Record<string, unknown>;
  ice_servers: RTCIceServer[];
}

export const api = {
  health: () => trackedJson<HealthResponse>("GET", "/api/health"),
  usage: () => trackedJson<UsageResponse>("GET", "/api/usage"),

  createRealtimeSecret: (opts: {
    model: string;
    continuous: boolean;
    eagerness?: "eager" | "balanced" | "patient";
    avatar: string;
    modalities?: Array<"slr" | "asr" | "slg">;
  }) => trackedJson<RealtimeSecretResponse>("POST", "/api/realtime/secret", opts),

  uploadFile: async (file: File): Promise<{ id: string; status: string }> => {
    const started = performance.now();
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/files", { method: "POST", body: fd });
    const data = (await res.json()) as Record<string, unknown>;
    const latencyMs = Number(res.headers.get("X-Telemetry-Latency-Ms")) || Math.round(performance.now() - started);
    emitTelemetry({
      id: crypto.randomUUID(),
      timestamp: new Date().toLocaleTimeString(),
      method: "POST",
      endpoint: "POST /files",
      status: res.status,
      latencyMs,
      resourceId: typeof data?.id === "string" ? data.id : undefined,
    });
    if (!res.ok) {
      const errObj = data?.error as Record<string, unknown> | undefined;
      throw new Error(typeof errObj?.message === "string" ? errObj.message : "File upload failed");
    }
    return data as { id: string; status: string };
  },

  getFile: (id: string) => trackedJson<{ id: string; status: string; error?: { message?: string } }>("GET", `/api/files/${encodeURIComponent(id)}`),

  createTranslation: (opts: {
    model: string;
    useOfficialSample?: boolean;
    file_id?: string;
    url?: string;
    hint?: string;
  }) => trackedJson<TranslationJob>("POST", "/api/translations", opts),

  getTranslation: (id: string) =>
    trackedJson<TranslationJob>("GET", `/api/translations/${encodeURIComponent(id)}`),

  createGeneration: (opts: { text: string; avatar?: string }) =>
    trackedJson<GenerationJob>("POST", "/api/generations", opts),

  getGeneration: (id: string) =>
    trackedJson<GenerationJob>("GET", `/api/generations/${encodeURIComponent(id)}`),

  synthesizeSpeech: async (text: string, voice: "default-female" | "default-male" = "default-female"): Promise<Blob> => {
    const started = performance.now();
    const res = await fetch("/api/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice }),
    });
    const latencyMs = Number(res.headers.get("X-Telemetry-Latency-Ms")) || Math.round(performance.now() - started);
    emitTelemetry({
      id: crypto.randomUUID(),
      timestamp: new Date().toLocaleTimeString(),
      method: "POST",
      endpoint: "POST /audio/speech",
      status: res.status,
      latencyMs,
    });
    if (!res.ok) {
      let msg = `Speech synthesis failed (${res.status})`;
      try {
        const j = (await res.json()) as { error?: { message?: string } };
        if (j?.error?.message) msg = j.error.message;
      } catch {}
      throw new Error(msg);
    }
    return await res.blob();
  },

  submitFeedback: (opts: {
    segment_id: string;
    rating: "good" | "bad";
    correction?: string;
    comment?: string;
  }) => trackedJson<{ id: string; segment_id: string; created_at: number }>("POST", "/api/feedback", opts),
};
