import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");

function tokenState(headers: string) {
  const r = spawnSync("bash", ["scripts/token-health-issue.sh", "token-state"], {
    cwd: root,
    input: headers,
    encoding: "utf8",
  });
  return r.stdout.trim();
}

describe("token-state: what GitHub's answer says about a token", () => {
  // The case of 2026-12-24: read as "may not expire", it closed both warning issues.
  it("401 without an expiry header is an expired token, not one that never expires", () => {
    expect(tokenState("HTTP/2 401\r\nserver: github.com\r\n")).toBe("expired");
  });
  it("200 with the header gives the date", () => {
    const h = "HTTP/2 200\r\ngithub-authentication-token-expiration: 2026-12-24 08:00:00 UTC\r\n";
    expect(tokenState(h)).toBe("expires 2026-12-24 08:00:00 UTC");
  });
  it("200 without the header is a token without an expiry date", () => {
    expect(tokenState("HTTP/2 200\r\nserver: github.com\r\n")).toBe("no-expiry");
  });
  it.each(["", "HTTP/2 503\r\n", "HTTP/2 403\r\n"])("%j proves nothing", (h) => {
    expect(tokenState(h)).toBe("unknown");
  });
  it("the workflow asks token-state and never closes an issue on an unknown answer", () => {
    const yml = readFileSync(path.join(root, ".github/workflows/token-health.yml"), "utf8");
    expect(yml).toContain("token-health-issue.sh token-state");
    expect(yml).not.toContain("token-health-issue.sh parse-expiry");
    const unknown = yml.split("*)\n").pop()!.split("esac")[0];
    expect(unknown).not.toContain("close-if-open");
  });
});

describe("contract test: a rejected token is named as the cause", () => {
  it("says which token is expired and does not claim a broken contract", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "scorecard-"));
    const bin = path.join(dir, "scorecard");
    // What scorecard 5.5.0 did in run 52094267025: exit 0, nothing on stdout, the 401 on stderr.
    writeFileSync(bin, '#!/usr/bin/env bash\necho "repo unreachable: 401 Bad credentials []" >&2\n');
    chmodSync(bin, 0o755);
    const r = spawnSync("bash", ["scripts/e2e-scorecard-contract.sh"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, SCORECARD_BIN: bin, E2E_CLASSIC_PAT: "x", E2E_FINEGRAINED_PAT: "y" },
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("E2E_CLASSIC_PAT is expired or revoked");
    expect(r.stdout).toContain("E2E_FINEGRAINED_PAT is expired or revoked");
    expect(r.stdout).not.toContain("CONTRACT BROKEN");
  });
});
