import { describe, expect, it } from "vitest";
import { checkSkips } from "./skip-guard.mjs";

const root = "/repo";
const entry = { file: "lib/store/store.test.ts", suite: "Live DB", reason: "needs a test database" };
const report = (status: string, file = "/repo/lib/store/store.test.ts", suite = "Live DB") => ({
  testResults: [
    {
      name: file,
      assertionResults: [
        { status: "passed", ancestorTitles: ["Other"], title: "runs" },
        { status, ancestorTitles: [suite], title: "a" },
      ],
    },
  ],
});

describe("skip guard (trustscope#186)", () => {
  it("passes when every skip is on the allow-list, and counts it", () => {
    const r = checkSkips(report("skipped"), [entry], root);
    expect(r.ok).toBe(true);
    expect(r.counts).toEqual([1]);
  });

  it("fails on a skip in another file", () => {
    const r = checkSkips(report("skipped", "/repo/lib/other.test.ts"), [entry], root);
    expect(r.ok).toBe(false);
    expect(r.unlisted[0]).toContain("lib/other.test.ts");
  });

  it("fails on a skip in another suite of the same file", () => {
    const r = checkSkips(report("skipped", undefined, "Some other suite"), [entry], root);
    expect(r.ok).toBe(false);
  });

  it("treats todo as not run", () => {
    const r = checkSkips(report("todo", "/repo/lib/other.test.ts"), [entry], root);
    expect(r.unlisted).toHaveLength(1);
  });

  it("fails on a stale entry that skips nothing", () => {
    const r = checkSkips(report("passed"), [entry], root);
    expect(r.ok).toBe(false);
    expect(r.stale).toEqual(["lib/store/store.test.ts > Live DB"]);
  });
});
