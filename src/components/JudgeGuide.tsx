import { CheckCircle2, Film, Hand, MessageSquareHeart, X } from "lucide-react";
import type { TabId } from "../lib/prefs";

interface Props {
  onGo: (tab: TabId) => void;
  onHide: () => void;
}

const STEPS: Array<{ tab: TabId; title: string; body: string; cta: string; icon: typeof Film; api: string }> = [
  {
    tab: "judge",
    title: "1 · ASL → English in one click",
    body: "No ASL or webcam needed. Run Sign-Speak's official public ASL video through IRIS 5 and watch timed captions appear.",
    cta: "Open Judge Instant-Try",
    icon: Film,
    api: "POST /files · /sign/translations",
  },
  {
    tab: "phrases",
    title: "2 · English → ASL avatar reply",
    body: "Click a front-desk quick phrase (or type your own) to render a real 720p Sign-Speak signing avatar for the Deaf visitor.",
    cta: "Open Quick-Phrase Board",
    icon: MessageSquareHeart,
    api: "POST /sign/generations",
  },
  {
    tab: "live",
    title: "3 · Live two-way desk (camera)",
    body: "If you can sign and allow camera access, start the WebRTC desk: live ASL captions + spoken English one way, signing avatar the other.",
    cta: "Open Live Front Desk",
    icon: Hand,
    api: "WebRTC realtime · /audio/speech",
  },
];

export function JudgeGuide({ onGo, onHide }: Props) {
  return (
    <section
      aria-labelledby="judge-guide-title"
      className="rounded-2xl border-2 p-4 sm:p-5"
      style={{ backgroundColor: "var(--surface)", borderColor: "var(--accent)" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 id="judge-guide-title" className="flex items-center gap-2 text-base font-extrabold sm:text-lg">
            <CheckCircle2 className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            New here? Try SignBridge Desk in 3 steps (about 2 minutes)
          </h2>
          <p className="mt-1 text-sm opacity-85">
            Built for Deaf and hard-of-hearing visitors at clinic, pharmacy and office front desks. Every result below
            comes from the real Sign-Speak API — nothing is mocked.
          </p>
        </div>
        <button
          type="button"
          onClick={onHide}
          className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-xs font-bold"
          style={{ borderColor: "var(--border)" }}
          aria-label="Hide the 3-step guide"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" /> Hide guide
        </button>
      </div>
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {STEPS.map((s) => {
          const Icon = s.icon;
          return (
            <li
              key={s.tab}
              className="flex flex-col gap-2 rounded-xl border-2 p-3"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
            >
              <h3 className="flex items-center gap-2 text-sm font-extrabold">
                <Icon className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                {s.title}
              </h3>
              <p className="flex-1 text-xs leading-relaxed opacity-90">{s.body}</p>
              <p className="font-mono text-[11px] opacity-75">{s.api}</p>
              <button
                type="button"
                onClick={() => onGo(s.tab)}
                className="inline-flex items-center justify-center rounded-lg px-3 py-2 text-xs font-extrabold text-white"
                style={{ backgroundColor: "var(--accent)" }}
              >
                {s.cta}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
