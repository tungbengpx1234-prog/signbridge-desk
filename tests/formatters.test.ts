import { describe, expect, it } from "vitest";
import {
  INITIAL_REALTIME_STATE,
  buildIceTrickleFragment,
  canUseContinuousMode,
  exportConversationToSrt,
  exportConversationToTxt,
  exportConversationToVtt,
  exportSegmentsToSrt,
  exportSegmentsToVtt,
  formatSrtTimestamp,
  formatVttTimestamp,
  reduceRealtimeEvent,
} from "../src/lib/formatters";

describe("SRT & VTT formatters", () => {
  it("formats timestamps accurately", () => {
    expect(formatSrtTimestamp(0)).toBe("00:00:00,000");
    expect(formatSrtTimestamp(65.432)).toBe("00:01:05,432");
    expect(formatVttTimestamp(3661.5)).toBe("01:01:01.500");
    expect(formatSrtTimestamp(-5)).toBe("00:00:00,000");
  });

  it("exports timed segments to valid SRT and VTT", () => {
    const segs = [
      { id: "seg_1", start: 0.3, end: 1.6, text: "Hello everyone!" },
      { id: "seg_2", start: 1.767, end: 5.6, text: "Welcome to the front desk." },
    ];
    const srt = exportSegmentsToSrt(segs);
    expect(srt).toContain("1\n00:00:00,300 --> 00:00:01,600\nHello everyone!");
    expect(srt).toContain("2\n00:00:01,767 --> 00:00:05,600\nWelcome to the front desk.");

    const vtt = exportSegmentsToVtt(segs);
    expect(vtt.startsWith("WEBVTT\n\n")).toBe(true);
    expect(vtt).toContain("00:00:00.300 --> 00:00:01.600");
  });

  it("exports two-way conversation entries to SRT, VTT, and TXT", () => {
    const entries = [
      {
        id: "1",
        speaker: "visitor" as const,
        modality: "asl-live" as const,
        text: "I have a 2 PM appointment.",
        model: "iris.5.glance",
        timestamp: "10:00:01",
        offsetSec: 1,
      },
      {
        id: "2",
        speaker: "staff" as const,
        modality: "avatar-live" as const,
        text: "Welcome! Please have a seat.",
        model: "slg.3.md",
        timestamp: "10:00:06",
        offsetSec: 6,
      },
    ];
    expect(exportConversationToSrt(entries)).toContain("[Deaf Visitor (ASL)] I have a 2 PM appointment.");
    expect(exportConversationToVtt(entries)).toContain("[Front-Desk Staff] Welcome! Please have a seat.");
    const txt = exportConversationToTxt(entries);
    expect(txt).toContain("SignBridge Desk");
    expect(txt).toContain("DEAF VISITOR (ASL) (iris.5.glance): I have a 2 PM appointment.");
  });
});

describe("IRIS 5 helpers & RFC 8840 trickle ICE", () => {
  it("enforces continuous mode model eligibility", () => {
    expect(canUseContinuousMode("iris.5.glimpse")).toBe(false);
    expect(canUseContinuousMode("iris.5.glance")).toBe(true);
    expect(canUseContinuousMode("iris.5.view")).toBe(true);
    expect(canUseContinuousMode("iris.5.gaze")).toBe(true);
  });

  it("builds RFC 8840 SDP fragments grouped by mid", () => {
    const frag = buildIceTrickleFragment(
      [
        { sdpMid: "0", candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host" },
        { sdpMid: "1", candidate: "candidate:2 1 udp 2122260223 192.0.2.1 54322 typ host" },
        null,
      ],
      (mid) => (mid === "0" ? "audio" : "video")
    );
    expect(frag).toContain("m=audio 9 UDP/TLS/RTP/SAVPF 0\r\na=mid:0\r\na=candidate:1");
    expect(frag).toContain("m=video 9 UDP/TLS/RTP/SAVPF 0\r\na=mid:1\r\na=candidate:2");
    expect(frag).toContain("a=end-of-candidates\r\n");
  });
});

describe("reduceRealtimeEvent", () => {
  it("handles full session lifecycle and continuous segments", () => {
    let s = reduceRealtimeEvent(INITIAL_REALTIME_STATE, {
      type: "session.created",
      session: { id: "call_123" },
    });
    expect(s.phase).toBe("waiting");
    expect(s.sessionId).toBe("call_123");

    s = reduceRealtimeEvent(s, { type: "session.waiting", queue_position: 2 });
    expect(s.queuePosition).toBe(2);

    s = reduceRealtimeEvent(s, { type: "session.admitted", session: { id: "call_123" } });
    expect(s.phase).toBe("admitted");
    expect(s.queuePosition).toBeNull();

    s = reduceRealtimeEvent(s, { type: "slr.started" });
    expect(s.phase).toBe("signing");

    s = reduceRealtimeEvent(s, {
      type: "slr.transcript.delta",
      text: "Hello front desk",
      segments: [{ start: 0, end: 1.2, text: "Hello front desk", status: "tentative" }],
    });
    expect(s.liveCaption).toBe("Hello front desk");
    expect(s.liveSegments[0]?.status).toBe("tentative");

    s = reduceRealtimeEvent(s, {
      type: "slr.transcript.done",
      text: "Hello front desk!",
      segments: [{ id: "seg_9", start: 0, end: 1.5, text: "Hello front desk!", status: "final" }],
    });
    expect(s.phase).toBe("admitted");
    expect(s.liveCaption).toBe("Hello front desk!");

    s = reduceRealtimeEvent(s, { type: "slg.render.started", text: "Welcome!" });
    expect(s.avatarSigningText).toBe("Welcome!");

    s = reduceRealtimeEvent(s, { type: "slg.render.done" });
    expect(s.avatarSigningText).toBeNull();

    s = reduceRealtimeEvent(s, { type: "asr.muted" });
    expect(s.asrMuted).toBe(true);

    s = reduceRealtimeEvent(s, { type: "error", fatal: true, error: { message: "Quota hit" } });
    expect(s.phase).toBe("error");
    expect(s.lastError).toBe("Quota hit");
  });
});
