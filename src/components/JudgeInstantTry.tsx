import { useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Play,
  PlusCircle,
  ThumbsUp,
  Upload,
  Volume2,
} from "lucide-react";
import { api, type TranslationJob } from "../lib/api";
import { validateVideoUpload } from "../lib/prefs";
import {
  IRIS_MODELS,
  exportSegmentsToSrt,
  exportSegmentsToVtt,
  type ConversationEntry,
  type TranscriptSegment,
} from "../lib/formatters";

interface Props {
  captionClass: string;
  sampleVideoUrl: string;
  onSpeak: (text: string) => void;
  onAddEntry: (entry: Omit<ConversationEntry, "id" | "timestamp" | "offsetSec">) => void;
}

function downloadFile(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function JudgeInstantTry({ captionClass, sampleVideoUrl, onSpeak, onAddEntry }: Props) {
  const [model, setModel] = useState<string>("iris.5.glance");
  const [hint, setHint] = useState<string>("Front-desk / hackathon ASL signing");
  const [stage, setStage] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<TranslationJob | null>(null);
  const [videoSrc, setVideoSrc] = useState<string>(sampleVideoUrl);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [ratedSegs, setRatedSegs] = useState<Record<string, string>>({});

  const videoRef = useRef<HTMLVideoElement | null>(null);

  async function pollTranslation(id: string) {
    for (let i = 0; i < 60; i++) {
      const latest = await api.getTranslation(id);
      setJob(latest);
      if (latest.status === "completed") {
        setStage("Completed");
        return latest;
      }
      if (latest.status === "failed" || latest.status === "canceled") {
        throw new Error(latest.error?.message || `Translation ${latest.status}`);
      }
      setStage(`IRIS 5 ${latest.status}...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error("Timed out waiting for Sign-Speak translation job.");
  }

  async function handleRunOfficialSample() {
    setBusy(true);
    setError(null);
    setJob(null);
    setVideoSrc(sampleVideoUrl);
    setStage("Submitting official Sign-Speak ASL video to IRIS 5...");
    try {
      const created = await api.createTranslation({
        model,
        useOfficialSample: true,
        hint,
      });
      setJob(created);
      setStage("Queued on Sign-Speak IRIS 5...");
      await pollTranslation(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed");
      setStage(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadFile(file: File) {
    const problem = validateVideoUpload(file);
    if (problem) {
      setError(problem);
      setStage(null);
      return;
    }
    setBusy(true);
    setError(null);
    setJob(null);
    const localObjUrl = URL.createObjectURL(file);
    setVideoSrc(localObjUrl);
    setStage(`Uploading ${file.name} via POST /files...`);
    try {
      const uploaded = await api.uploadFile(file);
      let fileStatus = uploaded.status;
      for (let i = 0; i < 30 && fileStatus !== "ready"; i++) {
        setStage(`Sign-Speak inspecting media (${fileStatus})...`);
        await new Promise((r) => setTimeout(r, 1500));
        const check = await api.getFile(uploaded.id);
        fileStatus = check.status;
        if (fileStatus === "rejected") {
          throw new Error(check.error?.message || "Uploaded video was rejected by Sign-Speak.");
        }
      }
      setStage("Starting IRIS 5 translation...");
      const created = await api.createTranslation({
        model,
        file_id: uploaded.id,
        hint,
      });
      setJob(created);
      await pollTranslation(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload translation failed");
      setStage(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleRateSegment(seg: TranscriptSegment) {
    if (!seg.id) return;
    try {
      const res = await api.submitFeedback({
        segment_id: seg.id,
        rating: "good",
        comment: "Verified in SignBridge Desk Judge Instant-Try",
      });
      setRatedSegs((prev) => ({ ...prev, [seg.id!]: res.id }));
    } catch {
      // ignore
    }
  }

  const segments = job?.segments ?? [];

  return (
    <div className="space-y-4">
      <div
        className="rounded-2xl border-2 p-5"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-lg font-bold">Judge Instant-Try Mode (No ASL Knowledge Required)</h2>
            <p className="mt-1 text-sm opacity-85">
              Verify real Sign-Speak <strong>IRIS 5</strong> video translation in one click using Sign-Speak&rsquo;s own public ASL explainer video, or upload any <code>.mp4</code>/<code>.webm</code>/<code>.mov</code> ASL clip.
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className="flex w-full min-w-0 flex-wrap items-center gap-1.5 text-xs font-bold sm:w-auto sm:flex-nowrap">
              <span className="shrink-0">IRIS 5 Model:</span>
              <select
                value={model}
                disabled={busy}
                onChange={(e) => setModel(e.target.value)}
                className="w-full min-w-0 max-w-full rounded-lg border-2 px-2.5 py-2 text-xs font-bold sm:w-auto"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
              >
                {IRIS_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} — {m.desc}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={handleRunOfficialSample}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold text-white shadow-sm disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)" }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Run Official Sign-Speak ASL Sample
          </button>

          <label
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
          >
            <Upload className="h-4 w-4" />
            <span>Upload ASL Video (.mp4 / .webm / .mov)</span>
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              disabled={busy}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
                e.target.value = "";
              }}
            />
          </label>

          <input
            type="text"
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            placeholder="Optional context hint..."
            aria-label="Optional context hint for IRIS 5"
            className="min-w-[220px] flex-1 rounded-xl border-2 px-3 py-2.5 text-xs font-medium"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
          />
        </div>

        {stage && (
          <div
            role="status"
            className="mt-3 flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold"
            style={{ backgroundColor: "var(--accent-soft)" }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            <span>{stage}</span>
            {job?.id && <span className="ml-auto font-mono">Job ID: {job.id}</span>}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border-2 px-3.5 py-2.5 text-sm font-semibold"
            style={{ borderColor: "var(--danger)", backgroundColor: "rgba(185,28,28,0.1)" }}
          >
            {error}
          </div>
        )}
      </div>

      {/* Video + Synced Interactive Transcript */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div
          className="rounded-2xl border-2 p-4"
          style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
        >
          <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wide opacity-80">
            <span className="flex items-center gap-1.5">
              <Film className="h-4 w-4" /> ASL Video Player
            </span>
            <span className="font-mono">{currentTime.toFixed(1)}s</span>
          </div>
          <video
            ref={videoRef}
            key={videoSrc}
            src={videoSrc}
            controls
            playsInline
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            className="aspect-video w-full rounded-xl bg-slate-950"
          />
          {job?.text && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSpeak(job.text!)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white"
                style={{ backgroundColor: "var(--accent)" }}
              >
                <Volume2 className="h-3.5 w-3.5" /> Speak Full Transcript (TTS)
              </button>
              <button
                type="button"
                onClick={() =>
                  onAddEntry({
                    speaker: "visitor",
                    modality: "asl-video",
                    text: job.text!,
                    segmentId: segments[0]?.id,
                    model: job.model,
                    confidence: job.confidence,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-2 text-xs font-bold"
                style={{ borderColor: "var(--border)" }}
              >
                <PlusCircle className="h-3.5 w-3.5" /> Add to Conversation Log
              </button>
            </div>
          )}
        </div>

        <div
          className="flex flex-col rounded-2xl border-2 p-4"
          style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold">
              Synced Timed Segments ({segments.length})
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={segments.length === 0}
                onClick={() => downloadFile("iris5-captions.srt", exportSegmentsToSrt(segments), "text/plain")}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                style={{ borderColor: "var(--border)" }}
              >
                <Download className="h-3.5 w-3.5" /> SRT
              </button>
              <button
                type="button"
                disabled={segments.length === 0}
                onClick={() => downloadFile("iris5-captions.vtt", exportSegmentsToVtt(segments), "text/vtt")}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                style={{ borderColor: "var(--border)" }}
              >
                <Download className="h-3.5 w-3.5" /> VTT
              </button>
            </div>
          </div>

          <div className="max-h-[360px] flex-1 space-y-2 overflow-y-auto pr-1">
            {segments.length === 0 ? (
              <div className="rounded-xl border border-dashed p-6 text-center text-sm opacity-75" style={{ borderColor: "var(--border)" }}>
                Click &ldquo;Run Official Sign-Speak ASL Sample&rdquo; to see live IRIS 5 time-aligned English segments here. Click any segment to jump the video.
              </div>
            ) : (
              segments.map((seg, i) => {
                const active = currentTime >= seg.start && currentTime <= seg.end + 0.15;
                return (
                  <div
                    key={seg.id || i}
                    className="flex items-start justify-between gap-2 rounded-xl border-2 p-3 transition-colors"
                    style={{
                      backgroundColor: active ? "var(--accent-soft)" : "var(--surface-alt)",
                      borderColor: active ? "var(--accent)" : "var(--border)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.currentTime = seg.start;
                          void videoRef.current.play();
                        }
                      }}
                      className="flex-1 text-left"
                    >
                      <div className="font-mono text-[11px] font-bold opacity-75">
                        {seg.start.toFixed(2)}s → {seg.end.toFixed(2)}s
                        {seg.id ? ` · ${seg.id.slice(0, 12)}` : ""}
                      </div>
                      <div className={`mt-0.5 font-medium ${captionClass}`}>{seg.text}</div>
                    </button>
                    {seg.id && (
                      <button
                        type="button"
                        disabled={Boolean(ratedSegs[seg.id])}
                        onClick={() => void handleRateSegment(seg)}
                        title="Verify segment accuracy via POST /feedback"
                        className="shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold disabled:opacity-60"
                        style={{ borderColor: "var(--border)" }}
                      >
                        {ratedSegs[seg.id] ? "✓ Sent" : <ThumbsUp className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
