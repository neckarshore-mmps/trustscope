import { encode } from "next-auth/jwt";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";

/** The real Auth.js handler, unmocked: what /api/auth/session sends to the browser. */
afterEach(() => vi.unstubAllEnvs());

it.each([
  ["http", "authjs.session-token"],
  ["https", "__Secure-authjs.session-token"],
])("never serves the GitHub token on /api/auth/session (%s)", async (scheme, name) => {
  vi.resetModules();
  vi.stubEnv("AUTH_SECRET", "test-secret-not-real");
  vi.stubEnv("AUTH_TRUST_HOST", "true");
  vi.stubEnv("GITHUB_CLIENT_ID", "id");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "secret");
  const { handlers } = await import("@/auth");
  const value = await encode({
    token: { sub: "1", accessToken: "gho_user" },
    secret: "test-secret-not-real",
    salt: name,
  });
  const res = await handlers.GET(
    new NextRequest(`${scheme}://trustscope.test/api/auth/session`, {
      headers: { cookie: `${name}=${value}` },
    }),
  );
  const body = await res.text();
  // `expires` proves the session was recognised; without it the test would pass on "null".
  expect(body).toContain("expires");
  expect(body).not.toContain("gho_user");
});
