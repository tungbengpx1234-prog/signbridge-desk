import { useState } from "react";
import { Check, Download, Edit3, MessageSquare, ThumbsUp, Trash2, Volume2 } from "lucide-react";
import {
  exportConversationToSrt,
  exportConversationToTxt,
  exportConversationToVtt,
  type ConversationEntry,
} from "../lib/formatters";
import { api } from "../lib/api";

interface Props {
  entries: ConversationEntry[];
  captionClass: string;
  onSpeak: (text: string) => void;
  onUpdateEntry: (id: string, patch: Partial<ConversationEntry>) => void;
  onClear: () => void;
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ConversationTimeline({
  entries,
  captionClass,
  onSpeak,
  onUpdateEntry,
  onClear,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  async function handleSaveCorrection(entry: ConversationEntry) {
    const cleaned = draftText.trim();
    if (!cleaned) return;
    setSubmittingId(entry.id);
    let feedbackId = entry.feedbackId;
    if (entry.segmentId) {
      try {
        const res = await api.submitFeedback({
          segment_id: entry.segmentId,
          rating: "bad",
          correction: cleaned,
          comment: "Front-desk caption correction via SignBridge Desk",
        });
        feedbackId = res.id;
      } catch {
        // Keep local correction even if upstream feedback fails
      }
    }
    onUpdateEntry(entry.id, {
      originalText: entry.originalText ?? entry.text,
      text: cleaned,
      corrected: true,
      feedbackId,
    });
    setSubmittingId(null);
    setEditingId(null);
  }

  async function handleRateGood(entry: ConversationEntry) {
    if (!entry.segmentId) return;
    setSubmittingId(entry.id);
    try {
      const res = await api.submitFeedback({
        segment_id: entry.segmentId,
        rating: "good",
        comment: "Verified accurate at front desk",
      });
      onUpdateEntry(entry.id, { feedbackId: res.id });
    } catch {
      // ignore
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <section
      aria-label="Two-Way Conversation Log"
      className="rounded-2xl border-2 p-5"
      style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <MessageSquare className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
          <h2 className="text-lg font-bold">Two-Way Conversation Timeline</h2>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-bold"
            style={{ backgroundColor: "var(--surface-alt)" }}
          >
            {entries.length} {entries.length === 1 ? "turn" : "turns"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() =>
              downloadText("signbridge-conversation.srt", exportConversationToSrt(entries), "text/plain")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-xs font-bold disabled:opacity-40"
            style={{ borderColor: "var(--border)" }}
          >
            <Download className="h-3.5 w-3.5" /> Export SRT
          </button>
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() =>
              downloadText("signbridge-conversation.vtt", exportConversationToVtt(entries), "text/vtt")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-xs font-bold disabled:opacity-40"
            style={{ borderColor: "var(--border)" }}
          >
            <Download className="h-3.5 w-3.5" /> Export VTT
          </button>
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() =>
              downloadText("signbridge-conversation.txt", exportConversationToTxt(entries), "text/plain")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-xs font-bold disabled:opacity-40"
            style={{ borderColor: "var(--border)" }}
          >
            <Download className="h-3.5 w-3.5" /> Export TXT
          </button>
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 rounded-lg border-2 px-3 py-1.5 text-xs font-bold"
              style={{ borderColor: "var(--border)", color: "var(--danger)" }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed p-6 text-center text-sm opacity-80" style={{ borderColor: "var(--border)" }}>
          No conversation turns yet. Sign via Live Front Desk, run the Official Sign-Speak ASL Sample, or send a Quick-Phrase Avatar reply — every turn is logged here with timestamps, feedback, and SRT/VTT export.
        </p>
      ) : (
        <ol className="mt-4 space-y-3" aria-live="polite">
          {entries.map((entry) => {
            const isVisitor = entry.speaker === "visitor";
            const isEditing = editingId === entry.id;
            return (
              <li
                key={entry.id}
                className="rounded-xl border-2 p-4"
                style={{
                  backgroundColor: isVisitor ? "var(--surface-alt)" : "var(--surface)",
                  borderColor: isVisitor ? "var(--accent)" : "var(--border)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-md px-2 py-0.5 font-bold uppercase tracking-wide"
                      style={{
                        backgroundColor: isVisitor ? "var(--accent)" : "var(--surface-alt)",
                        color: isVisitor ? "#ffffff" : "var(--text)",
                      }}
                    >
                      {isVisitor ? "Deaf Visitor (ASL → EN)" : "Front-Desk Staff (EN → ASL)"}
                    </span>
                    <span className="font-mono opacity-75">{entry.timestamp}</span>
                    {entry.model && (
                      <span className="rounded border px-1.5 py-0.5 font-mono opacity-85" style={{ borderColor: "var(--border)" }}>
                        {entry.model}
                      </span>
                    )}
                    {typeof entry.confidence === "number" && (
                      <span className="opacity-75">conf {(entry.confidence * 100).toFixed(0)}%</span>
                    )}
                    {entry.corrected && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold">Corrected</span>
                    )}
                    {entry.feedbackId && (
                      <span className="rounded px-1.5 py-0.5 font-mono text-[11px]" style={{ backgroundColor: "var(--accent-soft)" }}>
                        ✓ {entry.feedbackId}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSpeak(entry.text)}
                      title="Speak aloud via Sign-Speak /audio/speech"
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <Volume2 className="h-3.5 w-3.5" /> Speak
                    </button>
                    {entry.segmentId && !entry.feedbackId && (
                      <button
                        type="button"
                        disabled={submittingId === entry.id}
                        onClick={() => handleRateGood(entry)}
                        title="Confirm accurate via Sign-Speak POST /feedback"
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold"
                        style={{ borderColor: "var(--border)" }}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" /> Accurate
                      </button>
                    )}
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(entry.id);
                          setDraftText(entry.text);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold"
                        style={{ borderColor: "var(--border)" }}
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Correct
                      </button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      aria-label="Edit caption text"
                      className="flex-1 rounded-lg border-2 px-3 py-2 text-sm"
                      style={{ backgroundColor: "var(--bg)", borderColor: "var(--accent)", color: "var(--text)" }}
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={submittingId === entry.id}
                        onClick={() => handleSaveCorrection(entry)}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-bold text-white"
                        style={{ backgroundColor: "var(--accent)" }}
                      >
                        <Check className="h-4 w-4" /> Save {entry.segmentId ? "& Send Feedback" : ""}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border px-3 py-2 text-xs font-bold"
                        style={{ borderColor: "var(--border)" }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className={`mt-2 font-medium leading-snug ${captionClass}`}>{entry.text}</p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
