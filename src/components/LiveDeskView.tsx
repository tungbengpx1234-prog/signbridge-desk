import { useEffect, useRef, useState } from "react";
import {
  Camera,
  FlipHorizontal2,
  Hand,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Send,
  Sparkles,
  Square,
  Volume2,
  XCircle,
} from "lucide-react";
import {
  AVATAR_OPTIONS,
  FRONT_DESK_QUICK_PHRASES,
  INITIAL_REALTIME_STATE,
  IRIS_MODELS,
  canUseContinuousMode,
  reduceRealtimeEvent,
  type ConversationEntry,
  type RealtimeState,
} from "../lib/formatters";
import { SignBridgeWebRTC } from "../lib/webrtc";

interface Props {
  captionClass: string;
  onAddEntry: (entry: Omit<ConversationEntry, "id" | "timestamp" | "offsetSec">) => void;
  onSpeak: (text: string) => void;
  onGenerateAvatarFallback: (text: string, avatar: string) => Promise<string | null>;
  latestAvatarUrl: string | null;
  latestAvatarText: string | null;
}

export function LiveDeskView({
  captionClass,
  onAddEntry,
  onSpeak,
  onGenerateAvatarFallback,
  latestAvatarUrl,
  latestAvatarText,
}: Props) {
  const [layout, setLayout] = useState<"split" | "visitor" | "staff">("split");
  const [model, setModel] = useState<string>("iris.5.glance");
  const [continuous, setContinuous] = useState<boolean>(true);
  const [avatar, setAvatar] = useState<string>("default-female");
  const [useMic, setUseMic] = useState<boolean>(false);
  const [mirrored, setMirrored] = useState<boolean>(true);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(true);
  const [rtState, setRtState] = useState<RealtimeState>(INITIAL_REALTIME_STATE);
  const [staffDraft, setStaffDraft] = useState<string>("");
  const [sendingFallback, setSendingFallback] = useState<boolean>(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const rtcRef = useRef<SignBridgeWebRTC | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const avatarVideoRef = useRef<HTMLVideoElement | null>(null);
  const [hasLiveAvatarStream, setHasLiveAvatarStream] = useState(false);

  useEffect(() => {
    const client = new SignBridgeWebRTC();
    rtcRef.current = client;
    return () => {
      void client.disconnect();
    };
  }, []);

  // Keyboard shortcuts: Space toggles signing when connected & not typing; Esc cancels avatar
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
      if (e.key === "Escape" && rtState.avatarSigningText) {
        rtcRef.current?.cancelAvatar();
      } else if (e.code === "Space" && !inInput) {
        if (rtState.phase === "admitted") {
          e.preventDefault();
          rtcRef.current?.startSigning();
        } else if (rtState.phase === "signing") {
          e.preventDefault();
          rtcRef.current?.stopSigning();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rtState.phase, rtState.avatarSigningText]);

  async function handleConnect() {
    setConnectError(null);
    setHasLiveAvatarStream(false);
    setRtState({ ...INITIAL_REALTIME_STATE, phase: "connecting" });
    try {
      await rtcRef.current?.connect({
        model,
        continuous: continuous && canUseContinuousMode(model),
        avatar,
        useMic,
        onLocalStream: (stream) => {
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
          }
        },
        onAvatarStream: (stream) => {
          setHasLiveAvatarStream(true);
          if (avatarVideoRef.current) {
            avatarVideoRef.current.srcObject = stream;
          }
        },
        onEvent: (evt) => {
          setRtState((prev) => reduceRealtimeEvent(prev, evt));
          const type = typeof evt.type === "string" ? evt.type : "";
          if (type === "slr.transcript.done" && typeof evt.text === "string" && evt.text.trim()) {
            const segs = Array.isArray(evt.segments) ? (evt.segments as Array<{ id?: string }>) : [];
            onAddEntry({
              speaker: "visitor",
              modality: "asl-live",
              text: evt.text.trim(),
              segmentId: segs[0]?.id,
              model: typeof evt.model === "string" ? evt.model : model,
              confidence: typeof evt.confidence === "number" ? evt.confidence : undefined,
            });
            if (autoSpeak) {
              onSpeak(evt.text.trim());
            }
          } else if (type === "asr.transcript.done" && typeof evt.text === "string" && evt.text.trim()) {
            onAddEntry({
              speaker: "staff",
              modality: "speech-live",
              text: evt.text.trim(),
              model: "asr.1",
            });
            rtcRef.current?.renderAvatar(evt.text.trim());
          }
        },
      });
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : "Could not connect WebRTC session.");
      setRtState({ ...INITIAL_REALTIME_STATE, phase: "error", lastError: err instanceof Error ? err.message : "Connection error" });
    }
  }

  async function handleDisconnect() {
    await rtcRef.current?.disconnect();
    setHasLiveAvatarStream(false);
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (avatarVideoRef.current) avatarVideoRef.current.srcObject = null;
    setRtState(INITIAL_REALTIME_STATE);
  }

  async function handleSendStaffReply(textToSend?: string) {
    const clean = (textToSend ?? staffDraft).trim();
    if (!clean) return;
    if (!textToSend) setStaffDraft("");

    const isLive = rtState.phase === "admitted" || rtState.phase === "signing";
    if (isLive && rtcRef.current?.renderAvatar(clean)) {
      onAddEntry({
        speaker: "staff",
        modality: "avatar-live",
        text: clean,
        model: "slg.3.md (WebRTC)",
      });
      return;
    }

    // Seamless fallback: generate real 720p signing avatar clip via POST /sign/generations
    setSendingFallback(true);
    try {
      const url = await onGenerateAvatarFallback(clean, avatar);
      onAddEntry({
        speaker: "staff",
        modality: "avatar-clip",
        text: clean,
        model: "slg.3.md",
        avatarUrl: url ?? undefined,
      });
    } finally {
      setSendingFallback(false);
    }
  }

  const isConnected = rtState.phase === "admitted" || rtState.phase === "signing";
  const isBusy = rtState.phase === "connecting" || rtState.phase === "waiting";

  const statusMeta = {
    idle: { label: "Desk Offline — Connect WebRTC or Use Instant Avatar Reply", tone: "var(--surface-alt)" },
    connecting: { label: "Connecting to Sign-Speak IRIS 5 WebRTC...", tone: "var(--accent-soft)" },
    waiting: {
      label:
        rtState.queuePosition !== null
          ? `In Sign-Speak Waiting Room (Position #${rtState.queuePosition})...`
          : "Admitting Real-Time Session...",
      tone: "var(--accent-soft)",
    },
    admitted: { label: "Live & Ready — Visitor Can Press Space or Start Signing", tone: "var(--accent-soft)" },
    signing: { label: "LIVE SIGNING — IRIS 5 Recognizing ASL in Real Time", tone: "var(--accent)" },
    ended: { label: "Session Ended", tone: "var(--surface-alt)" },
    error: { label: "Connection Issue — Check Camera Permission or Try Again", tone: "rgba(185,28,28,0.2)" },
  }[rtState.phase];

  return (
    <div className="space-y-4">
      {/* Control Strip */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 p-4"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {!isConnected && !isBusy ? (
            <button
              type="button"
              onClick={handleConnect}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-sm"
              style={{ backgroundColor: "var(--accent)" }}
            >
              <PhoneCall className="h-4 w-4" />
              Start Live Two-Way WebRTC Desk
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white"
              style={{ backgroundColor: "var(--danger)" }}
            >
              <PhoneOff className="h-4 w-4" />
              End Live Session
            </button>
          )}

          <label className="flex items-center gap-1.5 text-xs font-semibold">
            <span>Model:</span>
            <select
              value={model}
              disabled={isConnected || isBusy}
              onChange={(e) => setModel(e.target.value)}
              className="rounded-lg border-2 px-2 py-1.5 text-xs font-bold"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
            >
              {IRIS_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-xs font-semibold">
            <span>Avatar:</span>
            <select
              value={avatar}
              disabled={isConnected || isBusy}
              onChange={(e) => setAvatar(e.target.value)}
              className="rounded-lg border-2 px-2 py-1.5 text-xs font-bold"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
            >
              {AVATAR_OPTIONS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
            <input
              type="checkbox"
              checked={continuous && canUseContinuousMode(model)}
              disabled={isConnected || isBusy || !canUseContinuousMode(model)}
              onChange={(e) => setContinuous(e.target.checked)}
            />
            <span>Continuous IRIS 5</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
            <input
              type="checkbox"
              checked={useMic}
              disabled={isConnected || isBusy}
              onChange={(e) => setUseMic(e.target.checked)}
            />
            <span>Staff Mic (ASR)</span>
          </label>
        </div>

        {/* Layout Focus Toggle */}
        <div
          role="group"
          aria-label="Desk View Layout"
          className="inline-flex rounded-xl border-2 p-0.5 text-xs font-bold"
          style={{ borderColor: "var(--border)" }}
        >
          {(
            [
              ["split", "Side-by-Side"],
              ["visitor", "Visitor Focus"],
              ["staff", "Staff Focus"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLayout(id)}
              className="rounded-lg px-2.5 py-1.5 transition-colors"
              style={{
                backgroundColor: layout === id ? "var(--accent)" : "transparent",
                color: layout === id ? "#ffffff" : "var(--text)",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Visual Status Banner (Deaf-First: always visual, never audio-only) */}
      <div
        role="status"
        aria-live="polite"
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold ${
          rtState.phase === "signing" ? "pulse-signing text-white" : ""
        }`}
        style={{
          backgroundColor: statusMeta.tone,
          borderColor: rtState.phase === "signing" ? "var(--accent)" : "var(--border)",
        }}
      >
        <span className="flex items-center gap-2">
          <span
            className="inline-block h-3 w-3 rounded-full"
            style={{
              backgroundColor:
                rtState.phase === "signing"
                  ? "#ffffff"
                  : isConnected
                  ? "var(--accent)"
                  : isBusy
                  ? "var(--warn)"
                  : "var(--text-muted)",
            }}
          />
          {statusMeta.label}
        </span>
        {rtState.sessionId && (
          <span className="font-mono text-xs opacity-85">Session: {rtState.sessionId}</span>
        )}
      </div>

      {(connectError || rtState.lastError) && (
        <div
          role="alert"
          className="rounded-xl border-2 px-4 py-3 text-sm font-semibold"
          style={{ borderColor: "var(--danger)", backgroundColor: "rgba(185,28,28,0.1)" }}
        >
          {connectError || rtState.lastError}
        </div>
      )}

      {/* Dual-View Grid */}
      <div
        className={`grid gap-4 ${
          layout === "split" ? "lg:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {/* LEFT PANE: DEAF VISITOR */}
        {layout !== "staff" && (
          <section
            aria-label="Deaf Visitor View"
            className="flex flex-col gap-4 rounded-2xl border-2 p-5"
            style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Hand className="h-5 w-5" style={{ color: "var(--accent)" }} />
                <h2 className="text-lg font-bold">Deaf Visitor View</h2>
              </div>
              <button
                type="button"
                onClick={() => setMirrored((m) => !m)}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold"
                style={{ borderColor: "var(--border)" }}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                {mirrored ? "Mirrored" : "Normal"}
              </button>
            </div>

            {/* Signing Avatar Output (Staff -> Visitor) */}
            <div
              className="relative overflow-hidden rounded-xl border-2"
              style={{ backgroundColor: "#020617", borderColor: "var(--accent)" }}
            >
              <div className="flex items-center justify-between bg-slate-900/90 px-3 py-1.5 text-xs font-bold text-teal-300">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  ASL Signing Avatar (Staff → Visitor)
                </span>
                {rtState.avatarSigningText && (
                  <button
                    type="button"
                    onClick={() => rtcRef.current?.cancelAvatar()}
                    className="inline-flex items-center gap-1 text-amber-300 underline"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Stop (Esc)
                  </button>
                )}
              </div>

              <div className="relative aspect-video w-full flex items-center justify-center bg-slate-950">
                <video
                  ref={avatarVideoRef}
                  autoPlay
                  playsInline
                  className={`h-full w-full object-contain ${hasLiveAvatarStream ? "block" : "hidden"}`}
                />
                {!hasLiveAvatarStream && latestAvatarUrl && (
                  <video
                    key={latestAvatarUrl}
                    src={latestAvatarUrl}
                    autoPlay
                    controls
                    playsInline
                    className="h-full w-full object-contain"
                  />
                )}
                {!hasLiveAvatarStream && !latestAvatarUrl && (
                  <div className="p-6 text-center text-sm text-slate-300">
                    When Front-Desk Staff sends a message or clicks a Quick Phrase, the real Sign-Speak ASL Avatar signs here in 720p.
                  </div>
                )}
              </div>

              {(rtState.avatarSigningText || latestAvatarText) && (
                <div className="border-t border-slate-800 bg-slate-900 px-3 py-2 text-sm font-semibold text-white">
                  Signing: &ldquo;{rtState.avatarSigningText || latestAvatarText}&rdquo;
                </div>
              )}
            </div>

            {/* Visitor Webcam + Start/Stop Signing */}
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div
                className="relative aspect-video overflow-hidden rounded-xl border-2 bg-slate-950"
                style={{ borderColor: rtState.phase === "signing" ? "var(--accent)" : "var(--border)" }}
              >
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`h-full w-full object-cover ${mirrored ? "-scale-x-100" : ""}`}
                />
                {!isConnected && !isBusy && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/85 p-4 text-center text-xs text-slate-200">
                    <Camera className="h-6 w-6 text-teal-400" />
                    <span>Click &ldquo;Start Live Two-Way WebRTC Desk&rdquo; above to stream webcam to IRIS 5</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {rtState.phase === "signing" ? (
                  <button
                    type="button"
                    onClick={() => rtcRef.current?.stopSigning()}
                    className="pulse-signing inline-flex items-center justify-center gap-2 rounded-xl px-5 py-4 text-base font-extrabold text-white"
                    style={{ backgroundColor: "var(--danger)" }}
                  >
                    <Square className="h-5 w-5" />
                    Stop Signing
                    <span className="text-xs font-normal opacity-90">(Space)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isConnected}
                    onClick={() => rtcRef.current?.startSigning()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-4 text-base font-extrabold text-white disabled:opacity-40"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    <Hand className="h-5 w-5" />
                    Start Signing
                    <span className="text-xs font-normal opacity-90">(Space)</span>
                  </button>
                )}
                <p className="text-center text-xs opacity-75">
                  No ASL camera handy? Try the <strong>Judge Instant-Try</strong> tab!
                </p>
              </div>
            </div>
          </section>
        )}

        {/* RIGHT PANE: FRONT-DESK STAFF */}
        {layout !== "visitor" && (
          <section
            aria-label="Front-Desk Staff View"
            className="flex flex-col justify-between gap-4 rounded-2xl border-2 p-5"
            style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">Front-Desk Staff View</h2>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={autoSpeak}
                      onChange={(e) => setAutoSpeak(e.target.checked)}
                    />
                    <span>Auto-Speak Captions</span>
                  </label>
                  {isConnected && useMic && (
                    <button
                      type="button"
                      onClick={() => rtcRef.current?.setAsrMuted(!rtState.asrMuted)}
                      className="inline-flex items-center gap-1 rounded-lg border-2 px-2.5 py-1 text-xs font-bold"
                      style={{ borderColor: "var(--border)" }}
                    >
                      {rtState.asrMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      {rtState.asrMuted ? "Mic Muted" : "Mic Live"}
                    </button>
                  )}
                </div>
              </div>

              {/* Giant High-Contrast Live Captions */}
              <div
                aria-live="polite"
                className="min-h-[160px] rounded-xl border-2 p-4"
                style={{ backgroundColor: "var(--surface-alt)", borderColor: "var(--border)" }}
              >
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wide opacity-75">
                  <span>Live ASL → English Captions (IRIS 5)</span>
                  {rtState.liveCaption && (
                    <button
                      type="button"
                      onClick={() => onSpeak(rtState.liveCaption)}
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-bold normal-case"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <Volume2 className="h-3.5 w-3.5" /> Speak Aloud
                    </button>
                  )}
                </div>

                {rtState.liveSegments.length > 0 ? (
                  <div className={`mt-3 flex flex-wrap gap-2 font-semibold leading-snug ${captionClass}`}>
                    {rtState.liveSegments.map((seg, i) => (
                      <span
                        key={seg.id || i}
                        className="rounded-lg px-2 py-0.5"
                        style={{
                          backgroundColor:
                            seg.status === "tentative"
                              ? "rgba(180,83,9,0.16)"
                              : seg.status === "finalizing"
                              ? "rgba(2,132,199,0.16)"
                              : "var(--accent-soft)",
                        }}
                      >
                        {seg.text}
                      </span>
                    ))}
                  </div>
                ) : rtState.liveCaption ? (
                  <p className={`mt-3 font-semibold leading-snug ${captionClass}`}>{rtState.liveCaption}</p>
                ) : (
                  <p className="mt-4 text-sm opacity-75">
                    Live captions from the Deaf visitor appear here in large, WCAG-AAA high-contrast text.
                  </p>
                )}
              </div>
            </div>

            {/* Staff Reply Composer */}
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wide opacity-80">
                Staff Reply → ASL Signing Avatar ({isConnected ? "Real-Time WebRTC SLG" : "720p Sign Generation"})
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendStaffReply();
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="text"
                  value={staffDraft}
                  onChange={(e) => setStaffDraft(e.target.value)}
                  placeholder="Type a front-desk reply to sign to the visitor..."
                  aria-label="Staff reply to sign in ASL"
                  className="flex-1 rounded-xl border-2 px-3.5 py-2.5 text-sm font-medium"
                  style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
                />
                <button
                  type="submit"
                  disabled={!staffDraft.trim() || sendingFallback}
                  className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  {sendingFallback ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Sign to Visitor
                </button>
              </form>

              {/* Quick Phrase Chips */}
              <div className="flex flex-wrap gap-1.5">
                {FRONT_DESK_QUICK_PHRASES.slice(0, 4).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={sendingFallback}
                    onClick={() => void handleSendStaffReply(p.text)}
                    className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors hover:opacity-85 disabled:opacity-40"
                    style={{ backgroundColor: "var(--surface-alt)", borderColor: "var(--border)" }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
