import { encode } from "next-auth/jwt";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Integration test for the "file as yourself" route (work-order §5 Phase 4).
 * The real GitHub OAuth handshake is not CI-testable (needs a real user + would file
 * real issues), so we mock `oauthConfigured` and the outbound `fetch` to GitHub, and
 * assert every branch of the env-gate + that a signed-in call POSTs AS the user (their own
 * bearer token) — the whole point of the feature. The token read is NOT mocked: the session
 * cookie is really encrypted, because a wrong cookie name or salt fails silently.
 */

const SECRET = "test-secret-not-real";
const NAMES = ["authjs.session-token", "__Secure-authjs.session-token"];

async function sessionCookie(name = NAMES[1], salt = name, secret = SECRET) {
  const token = { sub: "1", accessToken: "gho_user" };
  return `${name}=${await encode({ token, secret, salt })}`;
}

async function loadPOST(opts: { oauthConfigured: boolean }) {
  vi.resetModules();
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.doMock("@/auth", () => ({ oauthConfigured: opts.oauthConfigured }));
  const mod = await import("./route");
  return mod.POST;
}

function makeRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request("https://trustscope.neckarshore.ai/api/file-issue", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const validPayload = {
  owner: "ossf",
  repo: "scorecard",
  title: "TrustScope: suggested improvements",
  body: "Body with fixes.",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.doUnmock("@/auth");
});

describe("POST /api/file-issue", () => {
  it("returns 501 when OAuth is not configured", async () => {
    const POST = await loadPOST({ oauthConfigured: false });
    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(501);
    const json = await res.json();
    expect(json.error).toMatch(/not configured/i);
  });

  it("returns 401 + a signInUrl carrying the report as callbackUrl when signed out", async () => {
    const POST = await loadPOST({ oauthConfigured: true });
    const referer = "https://trustscope.neckarshore.ai/report?repo=ossf/scorecard";
    const res = await POST(makeRequest(validPayload, { referer }));
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.signInUrl).toContain("/api/auth/signin?callbackUrl=");
    expect(json.signInUrl).toContain(encodeURIComponent(referer));
  });

  it("falls back to '/' as callbackUrl when there is no referer", async () => {
    const POST = await loadPOST({ oauthConfigured: true });
    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.signInUrl).toBe(`/api/auth/signin?callbackUrl=${encodeURIComponent("/")}`);
  });

  it("returns 400 on invalid JSON (signed in)", async () => {
    const POST = await loadPOST({ oauthConfigured: true });
    const res = await POST(makeRequest("{ not json", { cookie: await sessionCookie() }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when owner/repo/title/body is missing (signed in)", async () => {
    const POST = await loadPOST({ oauthConfigured: true });
    const res = await POST(makeRequest({ owner: "ossf", repo: "scorecard" }, { cookie: await sessionCookie() }));
    expect(res.status).toBe(400);
  });

  it.each(NAMES)("files the issue AS the user (their bearer token) and returns the new issue URL: %s", async (name) => {
    const POST = await loadPOST({ oauthConfigured: true });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ html_url: "https://github.com/ossf/scorecard/issues/1" }),
      text: async () => "",
    }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(makeRequest(validPayload, { cookie: await sessionCookie(name) }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.url).toBe("https://github.com/ossf/scorecard/issues/1");

    // The security-critical assertion: acts AS the user, on the reported repo.
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/repos/ossf/scorecard/issues",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ authorization: "Bearer gho_user" }),
      }),
    );
  });

  it("returns 502 when GitHub rejects the issue", async () => {
    const POST = await loadPOST({ oauthConfigured: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 422,
        text: async () => "Validation failed",
      })),
    );
    const res = await POST(makeRequest(validPayload, { cookie: await sessionCookie() }));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error).toMatch(/HTTP 422/);
  });

  it("returns 401 and never calls GitHub when the session cookie does not decrypt", async () => {
    const POST = await loadPOST({ oauthConfigured: true });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const cookie of [
      // A cookie issued under one name is worthless under the other, in both directions.
      await sessionCookie(NAMES[1], NAMES[0]),
      await sessionCookie(NAMES[0], NAMES[1]),
      await sessionCookie(NAMES[1], NAMES[1], "another-secret"),
      `${NAMES[1]}=garbage`,
    ]) {
      expect((await POST(makeRequest(validPayload, { cookie }))).status).toBe(401);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 401 when AUTH_SECRET is missing", async () => {
    const POST = await loadPOST({ oauthConfigured: true });
    vi.stubEnv("AUTH_SECRET", "");
    const res = await POST(makeRequest(validPayload, { cookie: await sessionCookie() }));
    expect(res.status).toBe(401);
  });
});
