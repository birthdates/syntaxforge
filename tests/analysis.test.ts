import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeGrammarSets,
  computeShortestDerivations,
  firstOfSequence,
  parseGrammar,
  tokenizeInput,
} from "../src/index.js";

describe("FIRST / FOLLOW / Nullable Analysis", () => {
  it("computes exact FIRST, FOLLOW, and Nullable sets for classic expression grammar", () => {
    const g = parseGrammar(`
      E  -> T E'
      E' -> "+" T E' | ε
      T  -> F T'
      T' -> "*" F T' | ε
      F  -> "(" E ")" | id
    `);
    const sets = computeGrammarSets(g);

    assert.equal(sets.nullable.has("E'"), true);
    assert.equal(sets.nullable.has("T'"), true);
    assert.equal(sets.nullable.has("E"), false);

    assert.deepEqual([...sets.first.get("E")!].sort(), ["(", "id"]);
    assert.deepEqual([...sets.first.get("E'")!].sort(), ["+", "ε"]);
    assert.deepEqual([...sets.follow.get("E")!].sort(), ["$", ")"]);
    assert.deepEqual([...sets.follow.get("T")!].sort(), ["$", ")", "+"]);
    assert.deepEqual([...sets.follow.get("F")!].sort(), ["$", ")", "*", "+"]);
  });

  it("records provenance witnesses explaining set membership", () => {
    const g = parseGrammar(`
      S -> A "b"
      A -> "a" | ε
    `);
    const sets = computeGrammarSets(g);
    assert.ok(sets.firstWitnesses.get("S")!.some((w) => w.terminal === "a"));
    assert.ok(sets.firstWitnesses.get("S")!.some((w) => w.terminal === "b"));
    assert.ok(sets.followWitnesses.get("A")!.some((w) => w.terminal === "b"));
  });

  it("computes firstOfSequence accurately with nullable prefixes", () => {
    const g = parseGrammar(`
      S -> A B "c"
      A -> "a" | ε
      B -> "b" | ε
    `);
    const sets = computeGrammarSets(g);
    assert.deepEqual([...firstOfSequence(["A", "B", "c"], sets)].sort(), ["a", "b", "c"]);
    assert.deepEqual([...firstOfSequence(["A", "B"], sets)].sort(), ["a", "b", "ε"]);
    assert.deepEqual([...firstOfSequence([], sets)], ["ε"]);
  });
});

describe("Diagnostics & Tokenizer", () => {
  it("computes shortest derivations for nonterminals", () => {
    const g = parseGrammar(`
      E -> E "+" T | T
      T -> "(" E ")" | id
    `);
    const shortest = computeShortestDerivations(g);
    assert.deepEqual(shortest.get("T"), ["id"]);
    assert.deepEqual(shortest.get("E"), ["id"]);
  });

  it("tokenizes compact expressions and quoted keywords", () => {
    const g = parseGrammar(`
      E -> E "+" id | "(" E ")" | id
    `);
    const tokens = tokenizeInput(`id+(id+id)`, g);
    assert.deepEqual(
      tokens.map((t) => t.type),
      ["id", "+", "(", "id", "+", "id", ")"],
    );
  });
});
