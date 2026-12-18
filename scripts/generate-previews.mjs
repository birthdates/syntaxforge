import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildSLR1Table,
  getPresetById,
  parseEarley,
  parseGrammar,
  renderAutomatonSvg,
  renderParseTreeSvg,
  renderRailroadSvg,
} from "../dist/src/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = join(root, "docs");
mkdirSync(docsDir, { recursive: true });

// 1. Railroad diagram preview (LL(1) Arithmetic Expressions)
const exprPreset = getPresetById("expr-ll1");
const exprGrammar = parseGrammar(exprPreset.source);
writeFileSync(join(docsDir, "preview-railroad.svg"), renderRailroadSvg(exprGrammar), "utf8");

// 2. LR(0) Automaton preview (Dangling Else showing red conflict highlight)
const danglingPreset = getPresetById("dangling-else");
const danglingGrammar = parseGrammar(danglingPreset.source);
const slr = buildSLR1Table(danglingGrammar);
const conflictIds = new Set(slr.conflicts.map((c) => c.stateId));
writeFileSync(
  join(docsDir, "preview-automaton.svg"),
  renderAutomatonSvg(slr.automaton, conflictIds),
  "utf8",
);

// 3. Parse Tree preview
const parseRes = parseEarley(exprGrammar, "id + num * ( id - num )");
if (parseRes.tree) {
  writeFileSync(
    join(docsDir, "preview-parsetree.svg"),
    renderParseTreeSvg(parseRes.tree, "ArithmeticExprLL1 — Concrete Syntax Tree"),
    "utf8",
  );
}

console.log("Generated SVG visual previews in docs/:");
console.log("  - docs/preview-railroad.svg");
console.log("  - docs/preview-automaton.svg");
console.log("  - docs/preview-parsetree.svg");
