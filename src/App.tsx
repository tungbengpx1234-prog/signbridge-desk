import { useCallback, useEffect, useRef, useState } from "react";
import {
  Accessibility,
  Film,
  Hand,
  Keyboard,
  MessageSquareHeart,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { api, subscribeTelemetry, type HealthResponse, type TelemetryRecord, type UsageResponse } from "./lib/api";
import type { ConversationEntry } from "./lib/formatters";
import { LiveDeskView } from "./components/LiveDeskView";
import { JudgeInstantTry } from "./components/JudgeInstantTry";
import { QuickPhraseBoard } from "./components/QuickPhraseBoard";
import { ConversationTimeline } from "./components/ConversationTimeline";
import { JudgeGuide } from "./components/JudgeGuide";
import {
  PREF_KEYS,
  isFontScale,
  isTheme,
  parseStoredTimeline,
  safeStorageGet,
  safeStorageSet,
  searchForTab,
  tabFromSearch,
  type FontScale,
  type TabId,
} from "./lib/prefs";
import { TelemetryDrawer } from "./components/TelemetryDrawer";


const FONT_CLASSES: Record<FontScale, string> = {
  S: "text-base",
  M: "text-lg",
  L: "text-2xl",
  XL: "text-3xl",
};

export default function App() {
  const [tab, setTabState] = useState<TabId>(() =>
    typeof window === "undefined" ? "live" : tabFromSearch(window.location.search) ?? "live"
  );
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = safeStorageGet("local", PREF_KEYS.theme);
    if (isTheme(saved)) return saved;
    try {
      if (window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    } catch {
      // matchMedia unavailable: keep light default
    }
    return "light";
  });
  const [fontScale, setFontScale] = useState<FontScale>(() => {
    const saved = safeStorageGet("local", PREF_KEYS.fontScale);
    return isFontScale(saved) ? saved : "L";
  });
  const [showGuide, setShowGuide] = useState<boolean>(() => safeStorageGet("local", PREF_KEYS.guideHidden) !== "1");
  const [showShortcuts, setShowShortcuts] = useState(false);
  const shortcutsButtonRef = useRef<HTMLButtonElement | null>(null);
  const shortcutsCloseRef = useRef<HTMLButtonElement | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const [telemetry, setTelemetry] = useState<TelemetryRecord[]>([]);

  const [entries, setEntries] = useState<ConversationEntry[]>(() =>
    parseStoredTimeline<ConversationEntry>(safeStorageGet("session", PREF_KEYS.timeline))
  );
  const [avatarCache, setAvatarCache] = useState<Record<string, string>>({});
  const [latestAvatarUrl, setLatestAvatarUrl] = useState<string | null>(null);
  const [latestAvatarText, setLatestAvatarText] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const sessionStartRef = useRef<number>(Date.now());

  const setTab = useCallback((next: TabId) => {
    setTabState(next);
    try {
      const url = window.location.pathname + searchForTab(next) + window.location.hash;
      window.history.replaceState(null, "", url);
    } catch {
      // ignore history errors
    }
  }, []);

  // Persist accessibility preferences and the in-progress conversation (session only, never sent anywhere).
  useEffect(() => {
    safeStorageSet("local", PREF_KEYS.theme, theme);
  }, [theme]);
  useEffect(() => {
    safeStorageSet("local", PREF_KEYS.fontScale, fontScale);
  }, [fontScale]);
  useEffect(() => {
    safeStorageSet("session", PREF_KEYS.timeline, entries.length ? JSON.stringify(entries) : null);
  }, [entries]);

  // Shortcuts dialog: focus the close button on open, close on Escape, restore focus on close.
  useEffect(() => {
    if (!showShortcuts) return;
    shortcutsCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setShowShortcuts(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      shortcutsButtonRef.current?.focus();
    };
  }, [showShortcuts]);

  const handleHideGuide = useCallback(() => {
    setShowGuide(false);
    safeStorageSet("local", PREF_KEYS.guideHidden, "1");
  }, []);
  const handleShowGuide = useCallback(() => {
    setShowGuide(true);
    safeStorageSet("local", PREF_KEYS.guideHidden, null);
  }, []);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const unsub = subscribeTelemetry((rec) => {
      setTelemetry((prev) => [rec, ...prev].slice(0, 50));
    });
    void api.health().then(setHealth).catch(() => {});
    return unsub;
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  }, []);

  const handleRefreshUsage = useCallback(async () => {
    setLoadingUsage(true);
    try {
      const u = await api.usage();
      setUsage(u);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not load usage");
    } finally {
      setLoadingUsage(false);
    }
  }, [showToast]);

  const handleAddEntry = useCallback(
    (entry: Omit<ConversationEntry, "id" | "timestamp" | "offsetSec">) => {
      const now = new Date();
      const offsetSec = Math.max(0, (Date.now() - sessionStartRef.current) / 1000);
      setEntries((prev) => [
        ...prev,
        {
          ...entry,
          id: crypto.randomUUID(),
          timestamp: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          offsetSec,
        },
      ]);
    },
    []
  );

  const handleUpdateEntry = useCallback((id: string, patch: Partial<ConversationEntry>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }, []);

  const handleSpeak = useCallback(
    async (text: string) => {
      try {
        const blob = await api.synthesizeSpeech(text, "default-female");
        const url = URL.createObjectURL(blob);
        if (audioRef.current) {
          audioRef.current.pause();
        }
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Speech playback error");
      }
    },
    [showToast]
  );

  const handleGenerateAvatar = useCallback(
    async (text: string, avatar: string): Promise<string | null> => {
      const cacheKey = `${avatar}::${text}`;
      if (avatarCache[cacheKey]) {
        setLatestAvatarUrl(avatarCache[cacheKey]);
        setLatestAvatarText(text);
        return avatarCache[cacheKey];
      }
      const created = await api.createGeneration({ text, avatar });
      for (let i = 0; i < 60; i++) {
        const polled = await api.getGeneration(created.id);
        if (polled.status === "completed" && polled.output?.url) {
          const url = polled.output.url;
          setAvatarCache((prev) => ({ ...prev, [cacheKey]: url }));
          setLatestAvatarUrl(url);
          setLatestAvatarText(text);
          return url;
        }
        if (polled.status === "failed" || polled.status === "canceled") {
          throw new Error(polled.error?.message || `Avatar generation ${polled.status}`);
        }
        await new Promise((r) => setTimeout(r, 1800));
      }
      throw new Error("Timed out waiting for signing avatar video.");
    },
    [avatarCache]
  );

  const captionClass = FONT_CLASSES[fontScale];

  return (
    <div className={`min-h-screen ${theme === "dark" ? "theme-dark" : ""}`} style={{ backgroundColor: "var(--bg)", color: "var(--text)" }}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-teal-700 focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to main content
      </a>

      {/* Header & Accessibility Toolbar */}
      <header
        className="sticky top-0 z-30 border-b-2 backdrop-blur"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: "var(--accent)" }}
            >
              <Hand className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight sm:text-lg">SignBridge Desk</h1>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={{ backgroundColor: "var(--accent-soft)", color: "var(--text)" }}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: health?.apiConfigured ? "var(--accent)" : "var(--warn)" }}
                  />
                  {health?.apiConfigured ? "IRIS 5 Live" : "Checking API"}
                </span>
              </div>
              <p className="text-xs opacity-75">
                Accessible Two-Way ASL Front Desk · Powered by Sign-Speak IRIS 5
              </p>
            </div>
          </div>

          {/* WCAG-AAA Accessibility Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Caption font size"
              className="inline-flex items-center gap-0.5 rounded-xl border-2 p-0.5 text-xs font-bold"
              style={{ borderColor: "var(--border)" }}
            >
              <Accessibility className="mx-1.5 h-3.5 w-3.5 opacity-75" aria-hidden="true" />
              {(["S", "M", "L", "XL"] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setFontScale(sz)}
                  aria-pressed={fontScale === sz}
                  className="rounded-lg px-2 py-1"
                  style={{
                    backgroundColor: fontScale === sz ? "var(--accent)" : "transparent",
                    color: fontScale === sz ? "#ffffff" : "var(--text)",
                  }}
                >
                  {sz}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              className="inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-bold"
              style={{ borderColor: "var(--border)" }}
            >
              {theme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {theme === "light" ? "Dark AAA" : "Light AAA"}
            </button>

            <button
              type="button"
              ref={shortcutsButtonRef}
              onClick={() => setShowShortcuts(true)}
              aria-haspopup="dialog"
              className="inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-bold"
              style={{ borderColor: "var(--border)" }}
            >
              <Keyboard className="h-3.5 w-3.5" />
              Shortcuts
            </button>
          </div>
        </div>

        {/* Mode Navigation Tabs */}
        <nav
          aria-label="Workspace modes"
          className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2"
        >
          {(
            [
              { id: "live", label: "Live Front Desk (WebRTC)", icon: Hand },
              { id: "judge", label: "Judge Instant-Try (ASL Video)", icon: Film },
              { id: "phrases", label: "Quick-Phrase Avatar Board", icon: MessageSquareHeart },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={active ? "page" : undefined}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors sm:text-sm"
                style={{
                  backgroundColor: active ? "var(--accent)" : "var(--surface-alt)",
                  color: active ? "#ffffff" : "var(--text)",
                }}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Workspace */}
      <main id="main-content" className="mx-auto max-w-7xl space-y-5 px-4 py-5">
        {showGuide ? (
          <JudgeGuide onGo={setTab} onHide={handleHideGuide} />
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleShowGuide}
              className="rounded-lg border-2 px-3 py-1.5 text-xs font-bold"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
            >
              Show 3-step guide
            </button>
          </div>
        )}

        {toast && (
          <div
            role="status"
            className="rounded-xl border-2 px-4 py-2.5 text-sm font-bold"
            style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--accent)" }}
          >
            {toast}
          </div>
        )}

        {tab === "live" && (
          <LiveDeskView
            captionClass={captionClass}
            onAddEntry={handleAddEntry}
            onSpeak={handleSpeak}
            onGenerateAvatarFallback={handleGenerateAvatar}
            latestAvatarUrl={latestAvatarUrl}
            latestAvatarText={latestAvatarText}
          />
        )}

        {tab === "judge" && (
          <JudgeInstantTry
            captionClass={captionClass}
            sampleVideoUrl={
              health?.sampleVideoUrl ||
              "https://www.sign-speak.com/hackathon/hackathon-asl-explainer.mp4"
            }
            onSpeak={handleSpeak}
            onAddEntry={handleAddEntry}
          />
        )}

        {tab === "phrases" && (
          <QuickPhraseBoard
            captionClass={captionClass}
            avatarCache={avatarCache}
            onGenerateAvatar={handleGenerateAvatar}
            onAddEntry={handleAddEntry}
          />
        )}

        <ConversationTimeline
          entries={entries}
          captionClass={captionClass}
          onSpeak={handleSpeak}
          onUpdateEntry={handleUpdateEntry}
          onClear={() => setEntries([])}
        />

        <TelemetryDrawer
          health={health}
          usage={usage}
          records={telemetry}
          onRefreshUsage={handleRefreshUsage}
          loadingUsage={loadingUsage}
        />
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-6 text-center text-xs opacity-75">
        SignBridge Desk · Built for The IRIS 5 Hackathon (Sign-Speak) · MIT License · Zero API keys exposed in browser
      </footer>

      {/* Keyboard Shortcuts Modal */}
      {showShortcuts && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard Shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border-2 p-5"
            style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Keyboard Shortcuts</h2>
              <button
                type="button"
                ref={shortcutsCloseRef}
                onClick={() => setShowShortcuts(false)}
                aria-label="Close shortcuts dialog"
                className="rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li className="flex items-center justify-between">
                <span>Start / Stop Signing (Live WebRTC)</span>
                <kbd className="rounded border px-2 py-0.5 font-mono text-xs font-bold">Space</kbd>
              </li>
              <li className="flex items-center justify-between">
                <span>Send Staff Reply to Avatar</span>
                <kbd className="rounded border px-2 py-0.5 font-mono text-xs font-bold">Enter</kbd>
              </li>
              <li className="flex items-center justify-between">
                <span>Cancel Active Signing Avatar</span>
                <kbd className="rounded border px-2 py-0.5 font-mono text-xs font-bold">Esc</kbd>
              </li>
              <li className="flex items-center justify-between">
                <span>Navigate Controls</span>
                <kbd className="rounded border px-2 py-0.5 font-mono text-xs font-bold">Tab</kbd>
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
