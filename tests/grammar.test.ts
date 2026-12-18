import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  eliminateLeftRecursion,
  formatGrammar,
  GrammarSyntaxError,
  leftFactor,
  parseGrammar,
  validateGrammar,
} from "../src/index.js";

describe("Grammar Parser", () => {
  it("parses BNF rules with ->, ::=, and =", () => {
    const g = parseGrammar(`
      %name MultiArrow
      %start S
      S -> A B
      A ::= "a" | ε
      B = "b"
    `);
    assert.equal(g.name, "MultiArrow");
    assert.equal(g.startSymbol, "S");
    assert.deepEqual(g.nonterminals, ["S", "A", "B"]);
    assert.deepEqual(g.terminals, ["a", "b"]);
    assert.equal(g.productions.length, 4);
  });

  it("handles line comments and block comments", () => {
    const g = parseGrammar(`
      // line comment
      # hash comment
      /* multi-line
         comment */
      S -> "ok"
    `);
    assert.equal(g.productions.length, 1);
    assert.deepEqual(g.productions[0].rhs, ["ok"]);
  });

  it("desugars EBNF operators ?, *, +, and groups", () => {
    const g = parseGrammar(`
      %start List
      List -> "a" ("b" | "c")* "d"+ "e"?
    `);
    assert.ok(g.nonterminals.length > 1);
    assert.ok(g.productions.some((p) => p.synthetic));
    assert.ok(g.terminals.includes("a"));
    assert.ok(g.terminals.includes("b"));
    assert.ok(g.terminals.includes("c"));
    assert.ok(g.terminals.includes("d"));
    assert.ok(g.terminals.includes("e"));
  });

  it("throws GrammarSyntaxError on unterminated strings and bad syntax", () => {
    assert.throws(() => parseGrammar(`S -> "unterminated`), GrammarSyntaxError);
    assert.throws(() => parseGrammar(`S -> ("a"`), GrammarSyntaxError);
    assert.throws(() => parseGrammar(`/* unclosed`), GrammarSyntaxError);
    assert.throws(() => parseGrammar(``), GrammarSyntaxError);
  });

  it("round-trips through formatGrammar", () => {
    const g1 = parseGrammar(`
      %name RoundTrip
      %start E
      E -> E "+" T | T
      T -> num
    `);
    const text = formatGrammar(g1);
    const g2 = parseGrammar(text);
    assert.equal(g2.name, g1.name);
    assert.equal(g2.productions.length, g1.productions.length);
  });
});

describe("Grammar Validator", () => {
  it("detects unreachable nonterminals", () => {
    const g = parseGrammar(`
      S -> "a"
      Dead -> "b"
    `);
    const v = validateGrammar(g);
    assert.equal(v.valid, true);
    assert.deepEqual(v.unreachableNonterminals, ["Dead"]);
    assert.ok(v.diagnostics.some((d) => d.code === "W_UNREACHABLE"));
  });

  it("detects unproductive nonterminals", () => {
    const g = parseGrammar(`
      S -> Loop
      Loop -> "x" Loop
    `);
    const v = validateGrammar(g);
    assert.equal(v.valid, false);
    assert.ok(v.unproductiveNonterminals.includes("Loop"));
    assert.ok(v.diagnostics.some((d) => d.code === "E_UNPRODUCTIVE"));
  });

  it("detects direct and indirect left recursion", () => {
    const g1 = parseGrammar(`E -> E "+" id | id`);
    const v1 = validateGrammar(g1);
    assert.deepEqual(v1.directLeftRecursive, ["E"]);

    const g2 = parseGrammar(`
      A -> B "a" | "x"
      B -> A "b" | "y"
    `);
    const v2 = validateGrammar(g2);
    assert.ok(v2.indirectLeftRecursive.length >= 1);
  });

  it("detects unit cycles", () => {
    const g = parseGrammar(`
      A -> B
      B -> A | "x"
    `);
    const v = validateGrammar(g);
    assert.equal(v.valid, false);
    assert.ok(v.unitCycles.length >= 1);
  });

  it("detects duplicate productions", () => {
    const g = parseGrammar(`
      S -> "a" | "a"
    `);
    const v = validateGrammar(g);
    assert.ok(v.diagnostics.some((d) => d.code === "W_DUPLICATE_RULE"));
  });
});

describe("Grammar Transforms", () => {
  it("eliminates direct left recursion", () => {
    const g = parseGrammar(`
      E -> E "+" T | T
      T -> num
    `);
    const res = eliminateLeftRecursion(g);
    assert.equal(res.changed, true);
    const v = validateGrammar(res.grammar);
    assert.equal(v.leftRecursiveNonterminals.length, 0);
  });

  it("eliminates indirect left recursion via Paull's algorithm", () => {
    const g = parseGrammar(`
      A -> B "a" | "x"
      B -> A "b" | "y"
    `);
    const res = eliminateLeftRecursion(g);
    assert.equal(res.changed, true);
    const v = validateGrammar(res.grammar);
    assert.equal(v.leftRecursiveNonterminals.length, 0);
  });

  it("performs left factoring on shared prefixes", () => {
    const g = parseGrammar(`
      Stmt -> "if" cond "then" Stmt
            | "if" cond "then" Stmt "else" Stmt
            | other
    `);
    const res = leftFactor(g);
    assert.equal(res.changed, true);
    assert.ok(res.log.length > 0);
    assert.ok(res.grammar.nonterminals.some((nt) => nt.includes("_opt")));
  });
});
