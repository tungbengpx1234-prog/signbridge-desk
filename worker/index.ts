export interface Env {
  SIGN_SPEAK_API_KEY?: string;
  SIGN_SPEAK_BASE_URL?: string;
  ASSETS?: Fetcher;
}

export const ALLOWED_SLR_MODELS = new Set([
  "iris.5.glimpse",
  "iris.5.glance",
  "iris.5.view",
  "iris.5.gaze",
  "slr.4.md",
]);

export const CONTINUOUS_SLR_MODELS = new Set([
  "iris.5.glance",
  "iris.5.view",
  "iris.5.gaze",
]);

export const ALLOWED_AVATARS = new Set([
  "default-female",
  "default-male",
  "v2-subject-1",
  "v2-subject-2",
  "v2-subject-3",
]);

export const ALLOWED_VOICES = new Set(["default-female", "default-male"]);

export const OFFICIAL_SAMPLE_VIDEO_URL =
  "https://www.sign-speak.com/hackathon/hackathon-asl-explainer.mp4";

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const VIDEO_EXT = /\.(mp4|m4v|webm|mov|mkv|avi)$/i;

/** Edge-case guard for uploads: empty, non-video or oversized files get a clear 4xx instead of an upstream error. */
export function validateUploadFile(file: File): { status: number; message: string } | null {
  if (file.size === 0) {
    return { status: 400, message: "Uploaded file is empty. Please upload an ASL video (.mp4, .webm or .mov)." };
  }
  const type = (file.type || "").toLowerCase();
  const name = file.name || "";
  const looksVideo = type.startsWith("video/") || ((type === "" || type === "application/octet-stream") && VIDEO_EXT.test(name));
  if (!looksVideo) {
    return { status: 415, message: "Unsupported file type. Please upload an ASL video (.mp4, .webm or .mov)." };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { status: 413, message: "Video is larger than 100 MB. Please upload a shorter clip." };
  }
  return null;
}

function corsHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Expose-Headers": "X-Telemetry-Latency-Ms, X-Sign-Speak-Endpoint",
    ...extra,
  };
}

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    }),
  });
}

function getBaseUrl(env: Env): string {
  return (env.SIGN_SPEAK_BASE_URL || "https://api.sign-speak.com/v1").replace(/\/$/, "");
}

function requireApiKey(env: Env): string | null {
  const key = env.SIGN_SPEAK_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

async function parseJsonSafe(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const data = await request.json();
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function proxyJson(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  endpointLabel: string
): Promise<Response> {
  const started = Date.now();
  try {
    const upstream = await fetchImpl(url, init);
    const latencyMs = Date.now() - started;
    const text = await upstream.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text.slice(0, 500) };
    }
    return jsonResponse(parsed, upstream.status, {
      "X-Telemetry-Latency-Ms": String(latencyMs),
      "X-Sign-Speak-Endpoint": endpointLabel,
    });
  } catch (err) {
    const latencyMs = Date.now() - started;
    return jsonResponse(
      {
        error: {
          type: "upstream_network_error",
          message: err instanceof Error ? err.message : "Upstream Sign-Speak request failed",
        },
      },
      502,
      {
        "X-Telemetry-Latency-Ms": String(latencyMs),
        "X-Sign-Speak-Endpoint": endpointLabel,
      }
    );
  }
}

export async function handleApiRequest(
  request: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  // Health check (always available, never leaks secrets)
  if (path === "/api/health" && method === "GET") {
    return jsonResponse({
      ok: true,
      service: "signbridge-desk",
      version: "1.0.0",
      apiConfigured: Boolean(requireApiKey(env)),
      baseUrl: getBaseUrl(env),
      sampleVideoUrl: OFFICIAL_SAMPLE_VIDEO_URL,
      timestamp: new Date().toISOString(),
    });
  }

  const apiKey = requireApiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        error: {
          type: "configuration_error",
          message: "SIGN_SPEAK_API_KEY is not configured on the server.",
        },
      },
      503
    );
  }

  const base = getBaseUrl(env);
  const authHeaders = { Authorization: `Bearer ${apiKey}` };

  // GET /api/usage
  if (path === "/api/usage" && method === "GET") {
    const nowSec = Math.floor(Date.now() / 1000);
    const startTime = url.searchParams.get("start_time") || String(nowSec - 30 * 86400);
    const endTime = url.searchParams.get("end_time") || String(nowSec + 3600);
    return proxyJson(
      fetchImpl,
      `${base}/usage?start_time=${encodeURIComponent(startTime)}&end_time=${encodeURIComponent(endTime)}`,
      { method: "GET", headers: authHeaders },
      "GET /usage"
    );
  }

  // GET /api/models
  if (path === "/api/models" && method === "GET") {
    return proxyJson(
      fetchImpl,
      `${base}/models`,
      { method: "GET", headers: authHeaders },
      "GET /models"
    );
  }

  // POST /api/realtime/secret
  if (path === "/api/realtime/secret" && method === "POST") {
    const body = (await parseJsonSafe(request)) ?? {};
    const requestedModel = typeof body.model === "string" ? body.model : "iris.5.glance";
    if (!ALLOWED_SLR_MODELS.has(requestedModel)) {
      return jsonResponse({ error: { type: "validation_error", message: `Unsupported SLR model: ${requestedModel}` } }, 400);
    }

    const avatar = typeof body.avatar === "string" && ALLOWED_AVATARS.has(body.avatar)
      ? body.avatar
      : "default-female";
    const wantsContinuous = Boolean(body.continuous) && CONTINUOUS_SLR_MODELS.has(requestedModel);
    const eagerness =
      body.eagerness === "eager" || body.eagerness === "patient" ? body.eagerness : "balanced";
    const modalitiesRaw = Array.isArray(body.modalities) ? body.modalities : ["slr", "asr", "slg"];
    const modalities = modalitiesRaw.filter(
      (m): m is string => m === "slr" || m === "asr" || m === "slg"
    );
    if (modalities.length === 0) {
      return jsonResponse({ error: { type: "validation_error", message: "At least one modality is required." } }, 400);
    }

    const session: Record<string, unknown> = { modalities };
    if (modalities.includes("slr")) {
      const slrCfg: Record<string, unknown> = { model: requestedModel, fps: 15 };
      if (wantsContinuous) {
        slrCfg.continuous = true;
        slrCfg.eagerness = eagerness;
      }
      session.slr = slrCfg;
    }
    if (modalities.includes("asr")) {
      session.asr = { model: "asr.1" };
    }
    if (modalities.includes("slg")) {
      session.slg = { avatar, size: "480p", discourse_management: true };
    }

    const headers: Record<string, string> = {
      ...authHeaders,
      "Content-Type": "application/json",
    };
    if (wantsContinuous) {
      headers["Sign-Speak-Beta"] = "slr-continuous";
    }

    return proxyJson(
      fetchImpl,
      `${base}/realtime/client_secrets`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ expires_after_seconds: 120, session }),
      },
      "POST /realtime/client_secrets"
    );
  }

  // POST /api/files (multipart upload: purpose MUST come before file)
  if (path === "/api/files" && method === "POST") {
    let incoming: FormData;
    try {
      incoming = await request.formData();
    } catch {
      return jsonResponse({ error: { type: "validation_error", message: "Expected multipart/form-data with a file field." } }, 400);
    }
    const file = incoming.get("file");
    if (!file || typeof file === "string") {
      return jsonResponse({ error: { type: "validation_error", message: "Missing file upload." } }, 400);
    }
    const uploadProblem = validateUploadFile(file);
    if (uploadProblem) {
      return jsonResponse({ error: { type: "validation_error", message: uploadProblem.message } }, uploadProblem.status);
    }
    const outgoing = new FormData();
    outgoing.append("purpose", "input");
    outgoing.append("file", file, file.name || "upload.mp4");

    return proxyJson(
      fetchImpl,
      `${base}/files`,
      { method: "POST", headers: authHeaders, body: outgoing },
      "POST /files"
    );
  }

  // GET /api/files/:id
  const fileMatch = path.match(/^\/api\/files\/([a-zA-Z0-9_\-]+)$/);
  if (fileMatch && method === "GET") {
    return proxyJson(
      fetchImpl,
      `${base}/files/${encodeURIComponent(fileMatch[1])}`,
      { method: "GET", headers: authHeaders },
      "GET /files/{id}"
    );
  }

  // POST /api/translations
  if (path === "/api/translations" && method === "POST") {
    const body = await parseJsonSafe(request);
    if (!body) {
      return jsonResponse({ error: { type: "validation_error", message: "Invalid JSON body." } }, 400);
    }
    const model = typeof body.model === "string" ? body.model : "iris.5.glance";
    if (!ALLOWED_SLR_MODELS.has(model)) {
      return jsonResponse({ error: { type: "validation_error", message: `Unsupported model: ${model}` } }, 400);
    }

    let input: Record<string, string> | null = null;
    if (body.useOfficialSample === true) {
      input = { url: OFFICIAL_SAMPLE_VIDEO_URL };
    } else if (typeof body.file_id === "string" && body.file_id.trim().length > 0) {
      input = { file_id: body.file_id.trim() };
    } else if (typeof body.url === "string" && body.url.startsWith("https://")) {
      input = { url: body.url.trim() };
    }

    if (!input) {
      return jsonResponse(
        { error: { type: "validation_error", message: "Provide useOfficialSample, file_id, or an https:// url." } },
        400
      );
    }

    const payload: Record<string, unknown> = {
      model,
      input,
      response_format: "json",
    };
    if (typeof body.hint === "string" && body.hint.trim().length > 0) {
      payload.hint = body.hint.trim().slice(0, 200);
    }

    return proxyJson(
      fetchImpl,
      `${base}/sign/translations`,
      {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "POST /sign/translations"
    );
  }

  // GET /api/translations/:id
  const trMatch = path.match(/^\/api\/translations\/([a-zA-Z0-9_\-]+)$/);
  if (trMatch && method === "GET") {
    return proxyJson(
      fetchImpl,
      `${base}/sign/translations/${encodeURIComponent(trMatch[1])}`,
      { method: "GET", headers: authHeaders },
      "GET /sign/translations/{id}"
    );
  }

  // POST /api/generations
  if (path === "/api/generations" && method === "POST") {
    const body = await parseJsonSafe(request);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (text.length === 0 || text.length > 1000) {
      return jsonResponse(
        { error: { type: "validation_error", message: "text must be between 1 and 1000 characters." } },
        400
      );
    }
    const avatar =
      typeof body?.avatar === "string" && ALLOWED_AVATARS.has(body.avatar)
        ? body.avatar
        : "default-female";
    const background =
      body?.background === "solid" || body?.background === "transparent"
        ? body.background
        : "original";

    const payload: Record<string, unknown> = {
      model: "slg.3.md",
      input: { text },
      avatar,
      size: "720p",
      background,
    };
    if (background === "solid" && typeof body?.background_color === "string") {
      payload.background_color = body.background_color;
    }

    return proxyJson(
      fetchImpl,
      `${base}/sign/generations`,
      {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "POST /sign/generations"
    );
  }

  // GET /api/generations/:id
  const genMatch = path.match(/^\/api\/generations\/([a-zA-Z0-9_\-]+)$/);
  if (genMatch && method === "GET") {
    return proxyJson(
      fetchImpl,
      `${base}/sign/generations/${encodeURIComponent(genMatch[1])}`,
      { method: "GET", headers: authHeaders },
      "GET /sign/generations/{id}"
    );
  }

  // POST /api/speech (synchronous TTS -> audio/mpeg)
  if (path === "/api/speech" && method === "POST") {
    const body = await parseJsonSafe(request);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (text.length === 0 || text.length > 1000) {
      return jsonResponse(
        { error: { type: "validation_error", message: "text must be between 1 and 1000 characters." } },
        400
      );
    }
    const voice =
      typeof body?.voice === "string" && ALLOWED_VOICES.has(body.voice)
        ? body.voice
        : "default-female";

    const started = Date.now();
    try {
      const upstream = await fetchImpl(`${base}/audio/speech`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ input: text, voice, language: "en" }),
      });
      const latencyMs = Date.now() - started;
      if (!upstream.ok) {
        const errText = await upstream.text();
        let parsed: unknown = { error: { message: errText.slice(0, 300) } };
        try { parsed = JSON.parse(errText); } catch {}
        return jsonResponse(parsed, upstream.status, {
          "X-Telemetry-Latency-Ms": String(latencyMs),
          "X-Sign-Speak-Endpoint": "POST /audio/speech",
        });
      }
      const audioBuf = await upstream.arrayBuffer();
      return new Response(audioBuf, {
        status: 200,
        headers: corsHeaders({
          "Content-Type": upstream.headers.get("content-type") || "audio/mpeg",
          "Cache-Control": "no-store",
          "X-Telemetry-Latency-Ms": String(latencyMs),
          "X-Sign-Speak-Endpoint": "POST /audio/speech",
        }),
      });
    } catch (err) {
      return jsonResponse(
        { error: { type: "upstream_network_error", message: err instanceof Error ? err.message : "Speech request failed" } },
        502
      );
    }
  }

  // POST /api/feedback
  if (path === "/api/feedback" && method === "POST") {
    const body = await parseJsonSafe(request);
    const segmentId = typeof body?.segment_id === "string" ? body.segment_id.trim() : "";
    const rating = body?.rating === "good" || body?.rating === "bad" ? body.rating : null;
    if (!segmentId || !rating) {
      return jsonResponse(
        { error: { type: "validation_error", message: "segment_id and rating ('good' | 'bad') are required." } },
        400
      );
    }
    const payload: Record<string, string> = { segment_id: segmentId, rating };
    if (typeof body?.correction === "string" && body.correction.trim()) {
      payload.correction = body.correction.trim().slice(0, 500);
    }
    if (typeof body?.comment === "string" && body.comment.trim()) {
      payload.comment = body.comment.trim().slice(0, 500);
    }

    return proxyJson(
      fetchImpl,
      `${base}/feedback`,
      {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "POST /feedback"
    );
  }

  return jsonResponse({ error: { type: "not_found", message: `Unknown API route: ${method} ${path}` } }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("SignBridge Desk API is running. Static assets not bound.", { status: 200 });
  },
};
