#!/usr/bin/env node
// Skip guard (trustscope#186): a skipped test is a named decision, not silence.
//
// Reads Vitest's JSON report and the allow-list in config/skip-allowlist.json. Fails when
//   1. a test was skipped (or marked todo) that no allow-list entry covers, or
//   2. an allow-list entry covered no skipped test (it went stale and must be removed).
// Prints the number of skipped tests per entry, so allowed skips stay visible in every run.
//
// Usage: node scripts/skip-guard.mjs <vitest-json-report>
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const NOT_RUN = new Set(["skipped", "pending", "todo"]);

/**
 * Pure check, exported for scripts/skip-guard.test.ts.
 * @param {{ testResults: { name: string, assertionResults: { status: string, ancestorTitles: string[], title: string }[] }[] }} report
 * @param {{ file: string, suite: string, reason: string }[]} entries
 * @param {string} root absolute repository root, to make report paths relative
 */
export function checkSkips(report, entries, root) {
  const counts = entries.map(() => 0);
  const unlisted = [];
  for (const file of report.testResults) {
    const rel = path.relative(root, file.name).split(path.sep).join("/");
    for (const test of file.assertionResults) {
      if (!NOT_RUN.has(test.status)) continue;
      const i = entries.findIndex((e) => e.file === rel && test.ancestorTitles[0] === e.suite);
      if (i === -1) unlisted.push(`${rel} > ${[...test.ancestorTitles, test.title].join(" > ")} (${test.status})`);
      else counts[i] += 1;
    }
  }
  const stale = entries.filter((_, i) => counts[i] === 0).map((e) => `${e.file} > ${e.suite}`);
  return { counts, unlisted, stale, ok: unlisted.length === 0 && stale.length === 0 };
}

function main() {
  const reportPath = process.argv[2];
  if (!reportPath) {
    console.error("usage: node scripts/skip-guard.mjs <vitest-json-report>");
    process.exit(2);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const { entries } = JSON.parse(readFileSync(path.join(root, "config/skip-allowlist.json"), "utf8"));
  for (const e of entries) {
    if (!e.file || !e.suite || !e.reason) {
      console.error(`skip-allowlist: every entry needs file, suite and reason: ${JSON.stringify(e)}`);
      process.exit(1);
    }
  }
  const result = checkSkips(report, entries, root);
  entries.forEach((e, i) => console.log(`allowed: ${result.counts[i]} skipped in ${e.file} > ${e.suite}`));
  for (const u of result.unlisted) console.error(`NOT ALLOWED: skipped without an allow-list entry: ${u}`);
  for (const s of result.stale) console.error(`STALE: allow-list entry skips nothing any more, remove it: ${s}`);
  if (!result.ok) process.exit(1);
  console.log("skip guard: every skipped test is on the allow-list.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
