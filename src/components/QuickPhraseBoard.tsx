import { useState } from "react";
import { Check, Loader2, Play, PlusCircle, Send, Sparkles } from "lucide-react";
import {
  AVATAR_OPTIONS,
  FRONT_DESK_QUICK_PHRASES,
  type ConversationEntry,
} from "../lib/formatters";

interface Props {
  captionClass: string;
  avatarCache: Record<string, string>;
  onGenerateAvatar: (text: string, avatar: string) => Promise<string | null>;
  onAddEntry: (entry: Omit<ConversationEntry, "id" | "timestamp" | "offsetSec">) => void;
}

export function QuickPhraseBoard({
  captionClass,
  avatarCache,
  onGenerateAvatar,
  onAddEntry,
}: Props) {
  const [avatar, setAvatar] = useState<string>("default-female");
  const [customText, setCustomText] = useState<string>("");
  const [activePhrase, setActivePhrase] = useState<string | null>(null);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function triggerPhrase(text: string) {
    const clean = text.trim();
    if (!clean) return;
    setError(null);
    setLoadingText(clean);
    try {
      const url = await onGenerateAvatar(clean, avatar);
      if (url) {
        setActivePhrase(clean);
        setActiveVideoUrl(url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate signing avatar");
    } finally {
      setLoadingText(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
      {/* Left: Phrase Cards + Custom Input */}
      <div
        className="space-y-4 rounded-2xl border-2 p-5"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Front-Desk Quick-Phrase Avatar Board</h2>
            <p className="text-xs opacity-80">
              One-click realistic clinic &amp; reception responses signed in 720p ASL (<code>slg.3.md</code>). Generated clips are cached in browser memory for instant, $0-extra replay.
            </p>
          </div>
          <select
            value={avatar}
            onChange={(e) => setAvatar(e.target.value)}
            aria-label="Select signing avatar"
            className="rounded-lg border-2 px-2.5 py-1.5 text-xs font-bold"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
          >
            {AVATAR_OPTIONS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          {FRONT_DESK_QUICK_PHRASES.map((phrase) => {
            const cacheKey = `${avatar}::${phrase.text}`;
            const isCached = Boolean(avatarCache[cacheKey]);
            const isLoading = loadingText === phrase.text;
            return (
              <button
                key={phrase.id}
                type="button"
                disabled={Boolean(loadingText)}
                onClick={() => void triggerPhrase(phrase.text)}
                className="flex flex-col justify-between rounded-xl border-2 p-3.5 text-left transition-colors hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: activePhrase === phrase.text ? "var(--accent-soft)" : "var(--surface-alt)",
                  borderColor: activePhrase === phrase.text ? "var(--accent)" : "var(--border)",
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide">
                  <span style={{ color: "var(--accent)" }}>{phrase.category}</span>
                  {isCached && (
                    <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5" style={{ backgroundColor: "var(--surface)" }}>
                      <Check className="h-3 w-3" /> Cached
                    </span>
                  )}
                </div>
                <div className="mt-1 text-sm font-bold">{phrase.label}</div>
                <p className="mt-1 text-xs opacity-85">&ldquo;{phrase.text}&rdquo;</p>
                <div className="mt-2.5 inline-flex items-center gap-1 text-xs font-bold" style={{ color: "var(--accent)" }}>
                  {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  {isLoading ? "Generating 720p ASL..." : isCached ? "Play Instantly" : "Generate & Sign"}
                </div>
              </button>
            );
          })}
        </div>

        {/* Custom Staff Phrase */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void triggerPhrase(customText);
          }}
          className="flex flex-col gap-2 pt-2 sm:flex-row"
        >
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Or type any custom sentence to sign in 720p ASL..."
            aria-label="Custom front-desk sentence"
            className="flex-1 rounded-xl border-2 px-3.5 py-2.5 text-sm font-medium"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
          />
          <button
            type="submit"
            disabled={!customText.trim() || Boolean(loadingText)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
            style={{ backgroundColor: "var(--accent)" }}
          >
            {loadingText === customText.trim() ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Sign Custom Phrase
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="rounded-xl border-2 px-3.5 py-2 text-sm font-semibold"
            style={{ borderColor: "var(--danger)", backgroundColor: "rgba(185,28,28,0.1)" }}
          >
            {error}
          </div>
        )}
      </div>

      {/* Right: 720p Signing Avatar Display */}
      <div
        className="flex flex-col justify-between rounded-2xl border-2 p-5"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div>
          <div className="mb-3 flex items-center gap-2 text-sm font-bold">
            <Sparkles className="h-4 w-4" style={{ color: "var(--accent)" }} />
            <span>720p ASL Signing Avatar Output</span>
          </div>

          <div className="aspect-video overflow-hidden rounded-xl border-2 bg-slate-950" style={{ borderColor: "var(--accent)" }}>
            {activeVideoUrl ? (
              <video
                key={activeVideoUrl}
                src={activeVideoUrl}
                autoPlay
                controls
                playsInline
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-300">
                Select any Quick Phrase on the left to generate and play a real Sign-Speak 720p ASL avatar video.
              </div>
            )}
          </div>

          {activePhrase && (
            <div
              className="mt-3 rounded-xl border-2 p-3.5"
              style={{ backgroundColor: "var(--surface-alt)", borderColor: "var(--border)" }}
            >
              <div className="text-xs font-bold uppercase tracking-wide opacity-75">Displayed Caption</div>
              <p className={`mt-1 font-semibold ${captionClass}`}>{activePhrase}</p>
            </div>
          )}
        </div>

        {activePhrase && activeVideoUrl && (
          <button
            type="button"
            onClick={() =>
              onAddEntry({
                speaker: "staff",
                modality: "avatar-clip",
                text: activePhrase,
                model: "slg.3.md",
                avatarUrl: activeVideoUrl,
              })
            }
            className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
            style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
          >
            <PlusCircle className="h-4 w-4" />
            Log Reply to Conversation Timeline
          </button>
        )}
      </div>
    </div>
  );
}
