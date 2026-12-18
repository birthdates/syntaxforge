import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const cliPath = resolve("dist/src/cli/index.js");

function runCli(args: string[]): { stdout: string; status: number } {
  try {
    const stdout = execFileSync(process.execPath, [cliPath, ...args], {
      encoding: "utf8",
    });
    return { stdout, status: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; status?: number };
    return { stdout: e.stdout ?? "", status: e.status ?? 1 };
  }
}

describe("CLI", () => {
  it("lists presets", () => {
    const res = runCli(["presets"]);
    assert.equal(res.status, 0);
    assert.ok(res.stdout.includes("expr-ll1"));
    assert.ok(res.stdout.includes("dangling-else"));
  });

  it("analyzes example grammar as JSON", () => {
    const res = runCli(["analyze", "examples/expr.sf", "--json"]);
    assert.equal(res.status, 0);
    const data = JSON.parse(res.stdout);
    assert.equal(data.ll1.isLL1, true);
    assert.equal(data.slr1.isSLR1, true);
  });

  it("checks dangling-else with --strict returning non-zero exit code", () => {
    const res = runCli(["check", "examples/dangling_else.sf", "--strict"]);
    assert.equal(res.status, 1);
    assert.ok(res.stdout.includes("FAIL"));
  });

  it("parses input tokens with Earley and detects ambiguity", () => {
    const res = runCli([
      "parse",
      "examples/dangling_else.sf",
      "--engine",
      "earley",
      "--input",
      "if cond then if cond then other else other",
    ]);
    assert.equal(res.status, 0);
    assert.ok(res.stdout.includes("ACCEPTED"));
    assert.ok(res.stdout.includes("AMBIGUOUS"));
  });

  it("renders SVG railroad diagram via CLI", () => {
    const res = runCli(["diagram", "examples/expr.sf", "--kind", "railroad"]);
    assert.equal(res.status, 0);
    assert.ok(res.stdout.startsWith("<svg"));
  });
});
