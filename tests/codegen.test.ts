import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLR0Automaton,
  exportAnalysisJson,
  exportAutomatonDot,
  generateTypeScriptLL1Parser,
  getPresetById,
  parseEarley,
  parseGrammar,
  renderAutomatonSvg,
  renderParseTreeSvg,
  renderRailroadSvg,
} from "../src/index.js";

describe("Codegen & Exporters", () => {
  it("exports valid structured analysis JSON", () => {
    const g = parseGrammar(getPresetById("expr-ll1")!.source);
    const json = exportAnalysisJson(g);
    const parsed = JSON.parse(json);
    assert.equal(parsed.ll1.isLL1, true);
    assert.ok(parsed.sets.first.Expr.includes("id"));
  });

  it("exports Graphviz DOT for LR(0) automaton", () => {
    const g = parseGrammar(getPresetById("expr-lr")!.source);
    const dot = exportAutomatonDot(buildLR0Automaton(g));
    assert.ok(dot.startsWith("digraph"));
    assert.ok(dot.includes("->"));
    assert.ok(dot.includes("State I0"));
  });

  it("generates standalone TypeScript LL(1) parser code", () => {
    const g = parseGrammar(getPresetById("expr-ll1")!.source);
    const ts = generateTypeScriptLL1Parser(g);
    assert.ok(ts.includes("export function parse(tokens: string[])"));
    assert.ok(ts.includes("LL1_TABLE"));
  });

  it("refuses to generate LL(1) parser for conflicting grammar", () => {
    const g = parseGrammar(getPresetById("expr-lr")!.source);
    assert.throws(() => generateTypeScriptLL1Parser(g));
  });
});

describe("SVG Diagram Generators", () => {
  it("renders railroad diagram SVG", () => {
    const g = parseGrammar(getPresetById("expr-ll1")!.source);
    const svg = renderRailroadSvg(g);
    assert.ok(svg.startsWith("<svg"));
    assert.ok(svg.endsWith("</svg>"));
    assert.ok(svg.includes("Railroad Diagrams"));
  });

  it("renders LR(0) automaton SVG with conflict highlights", () => {
    const g = parseGrammar(getPresetById("dangling-else")!.source);
    const svg = renderAutomatonSvg(buildLR0Automaton(g), new Set([1]));
    assert.ok(svg.startsWith("<svg"));
    assert.ok(svg.includes("LR(0) Automaton"));
  });

  it("renders parse tree SVG", () => {
    const preset = getPresetById("expr-ll1")!;
    const g = parseGrammar(preset.source);
    const res = parseEarley(g, "id + num");
    assert.ok(res.tree);
    const svg = renderParseTreeSvg(res.tree);
    assert.ok(svg.startsWith("<svg"));
    assert.ok(svg.includes("Expr"));
  });
});
