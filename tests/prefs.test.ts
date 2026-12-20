import { describe, expect, it } from "vitest";
import {
  MAX_UPLOAD_BYTES,
  parseStoredTimeline,
  searchForTab,
  tabFromSearch,
  validateVideoUpload,
} from "../src/lib/prefs";

describe("judge deep links", () => {
  it("maps ?mode= and aliases to tabs", () => {
    expect(tabFromSearch("?mode=judge")).toBe("judge");
    expect(tabFromSearch("?mode=phrases")).toBe("phrases");
    expect(tabFromSearch("?tab=live")).toBe("live");
    expect(tabFromSearch("?mode=try")).toBe("judge");
    expect(tabFromSearch("?mode=unknown")).toBeNull();
    expect(tabFromSearch("")).toBeNull();
  });
  it("serializes tabs back to a shareable query", () => {
    expect(searchForTab("live")).toBe("");
    expect(searchForTab("judge")).toBe("?mode=judge");
  });
});

describe("upload pre-validation", () => {
  it("accepts normal ASL video files", () => {
    expect(validateVideoUpload({ name: "clip.mp4", size: 2_000_000, type: "video/mp4" })).toBeNull();
    expect(validateVideoUpload({ name: "clip.mov", size: 2_000_000, type: "" })).toBeNull();
  });
  it("rejects empty, non-video and oversized files with clear messages", () => {
    expect(validateVideoUpload({ name: "a.mp4", size: 0, type: "video/mp4" })).toMatch(/empty/);
    expect(validateVideoUpload({ name: "notes.pdf", size: 1000, type: "application/pdf" })).toMatch(/not a video/);
    expect(validateVideoUpload({ name: "big.mp4", size: MAX_UPLOAD_BYTES + 1, type: "video/mp4" })).toMatch(/100 MB/);
  });
});

describe("timeline persistence parsing", () => {
  const good = {
    id: "1",
    speaker: "visitor",
    modality: "asl-video",
    text: "Hello",
    timestamp: "12:00:00",
    offsetSec: 1.2,
  };
  it("restores valid rows and drops malformed ones", () => {
    const raw = JSON.stringify([good, { id: 2 }, null, { ...good, speaker: "robot" }]);
    expect(parseStoredTimeline(raw)).toEqual([good]);
  });
  it("never throws on corrupt storage", () => {
    expect(parseStoredTimeline("{not json")).toEqual([]);
    expect(parseStoredTimeline(null)).toEqual([]);
    expect(parseStoredTimeline('{"a":1}')).toEqual([]);
  });
});
