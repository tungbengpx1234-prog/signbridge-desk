import { describe, expect, it, vi } from "vitest";
import { OFFICIAL_SAMPLE_VIDEO_URL, handleApiRequest, type Env } from "../worker/index";

const TEST_ENV: Env = {
  SIGN_SPEAK_API_KEY: "s8k_sk_test_only_not_real",
  SIGN_SPEAK_BASE_URL: "https://api.sign-speak.com/v1",
};

describe("Cloudflare Worker API routes", () => {
  it("returns health without exposing secrets", async () => {
    const res = await handleApiRequest(new Request("https://desk.example/api/health"), TEST_ENV);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.apiConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain("s8k_sk_");
  });

  it("returns 503 when SIGN_SPEAK_API_KEY is missing", async () => {
    const res = await handleApiRequest(
      new Request("https://desk.example/api/usage"),
      { SIGN_SPEAK_BASE_URL: "https://api.sign-speak.com/v1" }
    );
    expect(res.status).toBe(503);
  });

  it("mints realtime secret with Sign-Speak-Beta header for continuous iris.5.glance and omits it for glimpse", async () => {
    const spy = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ id: "cs_1", client_secret: { value: "s8k_cs_1" }, ice_servers: [] }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    );

    const res1 = await handleApiRequest(
      new Request("https://desk.example/api/realtime/secret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "iris.5.glance", continuous: true, avatar: "default-female" }),
      }),
      TEST_ENV,
      spy
    );
    expect(res1.status).toBe(201);
    const init1 = spy.mock.calls[0]?.[1];
    expect((init1?.headers as Record<string, string>)["Sign-Speak-Beta"]).toBe("slr-continuous");

    const res2 = await handleApiRequest(
      new Request("https://desk.example/api/realtime/secret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "iris.5.glimpse", continuous: true }),
      }),
      TEST_ENV,
      spy
    );
    expect(res2.status).toBe(201);
    const init2 = spy.mock.calls[1]?.[1];
    expect((init2?.headers as Record<string, string>)["Sign-Speak-Beta"]).toBeUndefined();
  });

  it("validates translation inputs and forwards official sample URL", async () => {
    const spy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "slrtx_1", status: "queued", model: "iris.5.glance" }), { status: 202 })
    );

    const bad = await handleApiRequest(
      new Request("https://desk.example/api/translations", {
        method: "POST",
        body: JSON.stringify({ model: "iris.5.glance" }),
      }),
      TEST_ENV,
      spy
    );
    expect(bad.status).toBe(400);

    const good = await handleApiRequest(
      new Request("https://desk.example/api/translations", {
        method: "POST",
        body: JSON.stringify({ model: "iris.5.glance", useOfficialSample: true }),
      }),
      TEST_ENV,
      spy
    );
    expect(good.status).toBe(202);
    const sent = JSON.parse(String(spy.mock.calls[0]?.[1]?.body));
    expect(sent.input.url).toBe(OFFICIAL_SAMPLE_VIDEO_URL);
  });

  it("forwards /api/generations with slg.3.md and 720p and validates empty text", async () => {
    const spy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "slggen_1", status: "queued" }), { status: 202 })
    );

    const bad = await handleApiRequest(
      new Request("https://desk.example/api/generations", {
        method: "POST",
        body: JSON.stringify({ text: "   " }),
      }),
      TEST_ENV,
      spy
    );
    expect(bad.status).toBe(400);

    const ok = await handleApiRequest(
      new Request("https://desk.example/api/generations", {
        method: "POST",
        body: JSON.stringify({ text: "Welcome!", avatar: "default-male" }),
      }),
      TEST_ENV,
      spy
    );
    expect(ok.status).toBe(202);
    const sent = JSON.parse(String(spy.mock.calls[0]?.[1]?.body));
    expect(sent.model).toBe("slg.3.md");
    expect(sent.size).toBe("720p");
    expect(sent.avatar).toBe("default-male");
  });

  it("proxies binary MP3 bytes from /api/speech", async () => {
    const fakeMp3 = new Uint8Array([0xff, 0xf3, 0x64, 0xc4]);
    const spy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(fakeMp3, { status: 200, headers: { "Content-Type": "audio/mpeg" } })
    );
    const res = await handleApiRequest(
      new Request("https://desk.example/api/speech", {
        method: "POST",
        body: JSON.stringify({ text: "Hello front desk" }),
      }),
      TEST_ENV,
      spy
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("audio/mpeg");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.length).toBe(4);
  });

  it("validates /api/feedback and handles upstream network failures gracefully", async () => {
    const bad = await handleApiRequest(
      new Request("https://desk.example/api/feedback", {
        method: "POST",
        body: JSON.stringify({ segment_id: "seg_1", rating: "invalid" }),
      }),
      TEST_ENV
    );
    expect(bad.status).toBe(400);

    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error("ECONNRESET"));
    const fail = await handleApiRequest(
      new Request("https://desk.example/api/feedback", {
        method: "POST",
        body: JSON.stringify({ segment_id: "seg_1", rating: "good" }),
      }),
      TEST_ENV,
      failingFetch
    );
    expect(fail.status).toBe(502);
  });

  it("returns 404 for unknown API routes", async () => {
    const res = await handleApiRequest(new Request("https://desk.example/api/does-not-exist"), TEST_ENV);
    expect(res.status).toBe(404);
  });
});

describe("Upload edge-case validation (POST /api/files)", () => {
  async function postFile(file: File | null) {
    const fd = new FormData();
    if (file) fd.append("file", file, file.name);
    const spy = vi.fn<typeof fetch>().mockImplementation(
      async () => new Response(JSON.stringify({ id: "file_1", status: "ready" }), { status: 200 })
    );
    const res = await handleApiRequest(
      new Request("https://desk.example/api/files", { method: "POST", body: fd }),
      TEST_ENV,
      spy
    );
    return { res, spy };
  }

  it("rejects an empty upload with 400 before calling Sign-Speak", async () => {
    const { res, spy } = await postFile(new File([], "empty.mp4", { type: "video/mp4" }));
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("rejects a non-video upload with 415", async () => {
    const { res, spy } = await postFile(new File(["hello"], "notes.txt", { type: "text/plain" }));
    expect(res.status).toBe(415);
    expect(spy).not.toHaveBeenCalled();
  });

  it("forwards a valid video upload upstream", async () => {
    const { res, spy } = await postFile(new File([new Uint8Array(1024)], "clip.mp4", { type: "video/mp4" }));
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
