import { useState } from "react";
import { Activity, ChevronDown, ChevronUp, RefreshCw, ShieldCheck } from "lucide-react";
import type { HealthResponse, TelemetryRecord, UsageResponse } from "../lib/api";

interface Props {
  health: HealthResponse | null;
  usage: UsageResponse | null;
  records: TelemetryRecord[];
  onRefreshUsage: () => void;
  loadingUsage: boolean;
}

export function TelemetryDrawer({
  health,
  usage,
  records,
  onRefreshUsage,
  loadingUsage,
}: Props) {
  const [open, setOpen] = useState(false);

  const totalCredits =
    usage?.data?.reduce((acc, d) => acc + (typeof d.credits === "number" ? d.credits : 0), 0) ?? null;
  const usedSec = usage?.quota?.input_seconds?.used_seconds ?? null;
  const limitSec = usage?.quota?.input_seconds?.limit_seconds ?? null;

  return (
    <section
      aria-label="IRIS 5 API Telemetry"
      className="rounded-2xl border-2 transition-colors"
      style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left font-semibold"
      >
        <span className="flex items-center gap-2.5 text-sm sm:text-base">
          <Activity className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
          <span>IRIS 5 API Telemetry &amp; Technical Proof</span>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-bold"
            style={{ backgroundColor: "var(--accent-soft)", color: "var(--text)" }}
          >
            {records.length} live {records.length === 1 ? "call" : "calls"}
          </span>
        </span>
        {open ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
      </button>

      {open && (
        <div
          className="space-y-4 border-t-2 px-5 py-4"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div
              className="rounded-xl border p-3"
              style={{ backgroundColor: "var(--surface-alt)", borderColor: "var(--border)" }}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide opacity-80">
                <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent)" }} />
                Backend Health
              </div>
              <div className="mt-1 text-sm font-bold">
                {health?.ok && health.apiConfigured
                  ? "Connected · Server-Side Key"
                  : health?.ok
                  ? "Online · Key Missing"
                  : "Checking..."}
              </div>
              <div className="mt-0.5 truncate text-xs opacity-75">
                {health?.baseUrl || "https://api.sign-speak.com/v1"}
              </div>
            </div>

            <div
              className="rounded-xl border p-3"
              style={{ backgroundColor: "var(--surface-alt)", borderColor: "var(--border)" }}
            >
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide opacity-80">
                <span>30-Day API Usage</span>
                <button
                  type="button"
                  onClick={onRefreshUsage}
                  disabled={loadingUsage}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-bold underline"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingUsage ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>
              <div className="mt-1 text-sm font-bold">
                {totalCredits !== null ? `${totalCredits.toFixed(3)} credits used (≈ $${(totalCredits * 0.25).toFixed(2)})` : "Click Refresh to query /v1/usage"}
              </div>
              <div className="mt-0.5 text-xs opacity-75">
                {usedSec !== null && limitSec
                  ? `${usedSec.toFixed(1)}s / ${limitSec.toLocaleString()}s quota`
                  : "Live metered via Sign-Speak /v1/usage"}
              </div>
            </div>

            <div
              className="rounded-xl border p-3"
              style={{ backgroundColor: "var(--surface-alt)", borderColor: "var(--border)" }}
            >
              <div className="text-xs font-semibold uppercase tracking-wide opacity-80">
                Verified Endpoints Wired
              </div>
              <div className="mt-1 text-xs leading-relaxed font-medium">
                /realtime/client_secrets · /realtime/calls · /files · /sign/translations · /sign/generations · /audio/speech · /feedback · /usage
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b-2 opacity-80" style={{ borderColor: "var(--border)" }}>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Sign-Speak Endpoint</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Latency</th>
                  <th className="py-2 pr-3">Resource ID</th>
                  <th className="py-2">Model</th>
                </tr>
              </thead>
              <tbody>
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-center opacity-75">
                      No API calls recorded yet. Run the Official ASL Sample or Quick Phrase to see live Sign-Speak telemetry.
                    </td>
                  </tr>
                ) : (
                  records.slice(0, 20).map((r) => (
                    <tr
                      key={r.id}
                      className="border-b"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <td className="py-2 pr-3 font-mono text-xs">{r.timestamp}</td>
                      <td className="py-2 pr-3 font-mono text-xs font-semibold">{r.endpoint}</td>
                      <td className="py-2 pr-3">
                        <span
                          className="rounded px-2 py-0.5 font-mono text-xs font-bold"
                          style={{
                            backgroundColor: r.status < 400 ? "var(--accent-soft)" : "rgba(185,28,28,0.18)",
                            color: "var(--text)",
                          }}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">{r.latencyMs} ms</td>
                      <td className="py-2 pr-3 font-mono text-xs">{r.resourceId || "—"}</td>
                      <td className="py-2 font-mono text-xs">{r.model || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
