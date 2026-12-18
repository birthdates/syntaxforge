import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLL1Table,
  buildLR0Automaton,
  buildSLR1Table,
  getPresetById,
  parseEarley,
  parseGrammar,
  parseLL1,
  parseSLR1,
} from "../src/index.js";

describe("LL(1) Engine", () => {
  it("builds conflict-free table and parses arithmetic expressions", () => {
    const preset = getPresetById("expr-ll1")!;
    const g = parseGrammar(preset.source);
    const table = buildLL1Table(g);
    assert.equal(table.isLL1, true);
    assert.equal(table.conflicts.length, 0);

    const res = parseLL1(g, preset.sampleInput, table);
    assert.equal(res.accepted, true);
    assert.ok(res.tree);
    assert.ok(res.steps.length > 5);
  });

  it("rejects invalid syntax with informative error trace", () => {
    const preset = getPresetById("expr-ll1")!;
    const g = parseGrammar(preset.source);
    const res = parseLL1(g, "id + * num");
    assert.equal(res.accepted, false);
    assert.ok(res.error);
    assert.ok(res.steps.some((s) => s.error));
  });

  it("detects left-recursion conflicts in LL(1)", () => {
    const preset = getPresetById("expr-lr")!;
    const g = parseGrammar(preset.source);
    const table = buildLL1Table(g);
    assert.equal(table.isLL1, false);
    assert.ok(table.conflicts.length > 0);
  });
});

describe("LR(0) & SLR(1) Engine", () => {
  it("builds LR(0) automaton and accepts left-recursive expressions", () => {
    const preset = getPresetById("expr-lr")!;
    const g = parseGrammar(preset.source);
    const auto = buildLR0Automaton(g);
    assert.ok(auto.states.length >= 10);

    const table = buildSLR1Table(g);
    assert.equal(table.isSLR1, true);
    assert.equal(table.conflicts.length, 0);

    const res = parseSLR1(g, preset.sampleInput, table);
    assert.equal(res.accepted, true);
    assert.ok(res.tree);
  });

  it("detects shift/reduce conflict and counterexample on dangling-else", () => {
    const preset = getPresetById("dangling-else")!;
    const g = parseGrammar(preset.source);
    const table = buildSLR1Table(g);
    assert.equal(table.isSLR1, false);
    assert.ok(table.conflicts.some((c) => c.kind === "shift/reduce"));
    assert.ok(table.conflicts.some((c) => c.terminal === "else"));
    assert.ok(table.conflicts[0].counterexample!.length > 0);
  });

  it("parses JSON subset cleanly in SLR(1)", () => {
    const preset = getPresetById("json")!;
    const g = parseGrammar(preset.source);
    const res = parseSLR1(g, preset.sampleInput);
    assert.equal(res.accepted, true);
  });
});

describe("Earley Engine", () => {
  it("parses left-recursive, LL(1), JSON, SQL, and Boolean grammars", () => {
    for (const id of ["expr-ll1", "expr-lr", "json", "sql", "bool"]) {
      const preset = getPresetById(id)!;
      const g = parseGrammar(preset.source);
      const res = parseEarley(g, preset.sampleInput);
      assert.equal(res.accepted, true, `Expected preset '${id}' to parse`);
      assert.ok(res.tree);
    }
  });

  it("detects ambiguity and extracts multiple parse trees for dangling-else", () => {
    const preset = getPresetById("dangling-else")!;
    const g = parseGrammar(preset.source);
    const res = parseEarley(g, preset.sampleInput, 4);
    assert.equal(res.accepted, true);
    assert.equal(res.ambiguous, true);
    assert.ok((res.parseCount ?? 0) >= 2);
    assert.ok((res.alternateTrees?.length ?? 0) >= 1);
  });

  it("handles nullable productions accurately", () => {
    const g = parseGrammar(`
      S -> A B
      A -> "a" | ε
      B -> "b" | ε
    `);
    assert.equal(parseEarley(g, "").accepted, true);
    assert.equal(parseEarley(g, "a").accepted, true);
    assert.equal(parseEarley(g, "b").accepted, true);
    assert.equal(parseEarley(g, "a b").accepted, true);
    assert.equal(parseEarley(g, "c").accepted, false);
  });
});
