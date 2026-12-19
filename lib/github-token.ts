import { getToken } from "next-auth/jwt";

const SECURE_COOKIE = "__Secure-authjs.session-token";

/**
 * The signed-in user's GitHub token, read server-side from the encrypted session cookie.
 * It must never be put on the session object: /api/auth/session returns that to the browser.
 *
 * Auth.js names the cookie by protocol and uses the name as the decryption salt, so a wrong
 * name yields null without an error. The name is therefore taken from the cookie the request
 * carries, not guessed. Any doubt returns null, and the caller answers 401.
 */
export async function readGitHubToken(request: Request): Promise<string | null> {
  const secret = process.env.AUTH_SECRET;
  const cookie = request.headers.get("cookie");
  if (!secret || !cookie) return null;
  // Prefix match: a large session is split into `<name>.0`, `<name>.1`, ...
  const secureCookie = cookie
    .split(";")
    .some((part) => part.trim().startsWith(SECURE_COOKIE));
  // Only the cookie is passed on, so getToken's Authorization fallback stays unused.
  const token = await getToken({ req: { headers: new Headers({ cookie }) }, secret, secureCookie });
  return typeof token?.accessToken === "string" ? token.accessToken : null;
}
