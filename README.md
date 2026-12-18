# SyntaxForge

**Interactive Context-Free Grammar & Parser Workbench** — Analyze, transform, visualize, debug, and export BNF/EBNF grammars across **LL(1)**, **LR(0)/SLR(1)**, and **Earley** parsing engines with **zero runtime dependencies**.

[![CI](https://github.com/birthdates/syntaxforge/actions/workflows/ci.yml/badge.svg)](https://github.com/birthdates/syntaxforge/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-3fb950.svg)](https://nodejs.org/)
[![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-brightgreen.svg)](#)

---

## Why SyntaxForge?

Designing formal grammars for DSLs, config languages, query languages, and compilers usually means wrestling with cryptic table conflicts, invisible left recursion, and ambiguous rules. **SyntaxForge** brings compiler front-end tooling into a single cohesive CLI, TypeScript library, and live interactive web studio:

- **BNF/EBNF Parser & Validator** — Supports `->`, `::=`, `=`, comments, directives (`%name`, `%start`, `%token`), epsilon productions, and automatic desugaring of `?`, `*`, `+`, and `(...)`. Detects unreachable nonterminals, unproductive nonterminals, direct & indirect left recursion, unit cycles, and duplicate rules.
- **Automated Grammar Transforms** — Direct and indirect **left-recursion elimination** (Paull's algorithm) and iterative **common-prefix left factoring**.
- **Explainable `FIRST` / `FOLLOW` / `Nullable` Sets** — Every set entry records a **provenance witness** explaining exactly which rule introduced it.
- **Three Full Parsing Engines**:
  - **LL(1)** — Predictive table builder, `FIRST/FIRST` and `FIRST/FOLLOW` conflict detection, and step-by-step stack tracer.
  - **LR(0) / SLR(1)** — Canonical item-set automaton construction, `ACTION`/`GOTO` table builder, shift/reduce & reduce/reduce conflict detection with **BFS shortest-prefix counterexamples**, and shift-reduce CST reconstruction.
  - **Earley** — Handles *all* context-free grammars (including left-recursive, nullable, and ambiguous grammars) and **extracts multiple parse trees** to prove ambiguity.
- **Publication-Grade SVG Visualizations** — Generates dark-mode Railroad Syntax Diagrams, LR(0) Automaton Graphs (with red conflict state highlights), and Concrete Syntax Trees directly as standalone SVGs.
- **Code Generation & CI Integration** — Export structured JSON analysis reports, Graphviz DOT graphs, or a standalone zero-dependency **TypeScript LL(1) parser**. Use `syntaxforge check --strict` in CI to fail builds on grammar conflicts.
- **Interactive Web Studio** — Live split-pane editor with 6 built-in grammars, real-time diagnostics, hover provenance tooltips, interactive parse tables, SVG automaton/railroad views, and step-by-step parse tracing.

---

## Visual Previews

### LR(0) Automaton with Conflict Highlighting (`examples/dangling_else.sf`)

![LR(0) Automaton Preview](docs/preview-automaton.svg)

### Railroad Syntax Diagrams (`examples/expr.sf`)

![Railroad Diagram Preview](docs/preview-railroad.svg)

### Concrete Syntax Tree (`id + num * ( id - num )`)

![Concrete Syntax Tree Preview](docs/preview-parsetree.svg)

---

## Quick Start

```bash
git clone https://github.com/birthdates/syntaxforge.git
cd syntaxforge
npm install
npm run build
```

### Launch the Interactive Web Studio

```bash
npm run studio
# Opens http://127.0.0.1:4173
```

---

## CLI Usage & Example Output

### Analyze a Grammar & Discover Conflict Counterexamples

```bash
node dist/src/cli/index.js analyze examples/dangling_else.sf
```

```text
=== SyntaxForge Analysis: DanglingElse ===
Start: Stmt | Nonterminals: 1 | Terminals: 5 | Productions: 3
LL(1): CONFLICT (1)  |  SLR(1): CONFLICT (1)

FIRST / FOLLOW Sets:
  Stmt
    FIRST : { if, other }
    FOLLOW: { $, else }

SLR(1) Conflicts:
  State I6 on 'else': shift/reduce | witness: if cond then other else
```

### Detect Ambiguity with the Earley Engine

```bash
node dist/src/cli/index.js parse examples/dangling_else.sf \
  --engine earley \
  --input "if cond then if cond then other else other"
```

```text
Earley: ACCEPTED (AMBIGUOUS: 2+ parses)

Trace (10 steps):
    1. CHART   Chart column S(0) holds 3 Earley items.
    2. CHART   Chart column S(1) holds 2 Earley items.
    3. CHART   Chart column S(2) holds 2 Earley items.
    4. CHART   Chart column S(3) holds 5 Earley items.
    5. CHART   Chart column S(4) holds 2 Earley items.
    6. CHART   Chart column S(5) holds 2 Earley items.
    7. CHART   Chart column S(6) holds 5 Earley items.
    8. CHART   Chart column S(7) holds 5 Earley items.
    9. CHART   Chart column S(8) holds 5 Earley items.
   10. ACCEPT  Chart column S(9) holds 5 Earley items.
```

### All CLI Commands

| Command | Description |
| --- | --- |
| `syntaxforge analyze <file> [--json]` | Run validation, FIRST/FOLLOW, LL(1), and SLR(1) analysis |
| `syntaxforge check <file> [--strict]` | CI verification gate (non-zero exit code on errors/conflicts) |
| `syntaxforge parse <file> --engine <ll1\|slr1\|earley> --input "<tokens>"` | Parse input and print step-by-step trace |
| `syntaxforge transform <file> [--elim-lr] [--left-factor]` | Apply grammar transformations and emit canonical BNF |
| `syntaxforge diagram <file> --kind <railroad\|automaton\|tree> [--format svg\|dot]` | Render SVG diagrams or Graphviz DOT |
| `syntaxforge export <file> --format <json\|ts\|dot>` | Export JSON report, standalone TypeScript LL(1) parser, or DOT |
| `syntaxforge presets` | List built-in example grammars |
| `syntaxforge serve [--port 4173]` | Start the interactive web studio |

---

## Programmatic TypeScript API

```ts
import {
  parseGrammar,
  computeGrammarSets,
  buildSLR1Table,
  parseEarley,
  renderRailroadSvg,
  generateTypeScriptLL1Parser,
} from "syntaxforge";

const grammar = parseGrammar(`
  %name Calc
  %start Expr
  Expr -> Expr "+" Term | Term
  Term -> num | "(" Expr ")"
`);

const sets = computeGrammarSets(grammar);
const slr = buildSLR1Table(grammar);
const result = parseEarley(grammar, "num + ( num + num )");

console.log({
  isSLR1: slr.isSLR1,
  accepted: result.accepted,
  firstOfExpr: [...sets.first.get("Expr")!],
});

const railroadSvg = renderRailroadSvg(grammar);
```

---

## Built-in Presets & Examples

| File / Preset | Description |
| --- | --- |
| `examples/expr.sf` | Right-factored arithmetic expressions (LL(1) & SLR(1)) |
| `expr-lr` | Natural left-recursive arithmetic expressions (SLR(1) only) |
| `examples/json.sf` | Recursive JSON object & array subset |
| `examples/sql.sf` | SQL `SELECT` / `FROM` / `WHERE` / `ORDER BY` subset |
| `bool` | Propositional boolean logic with operator precedence |
| `examples/dangling_else.sf` | Classic ambiguous if-then-else grammar |

---

## Testing & Verification

```bash
npm run typecheck   # Strict TypeScript checking
npm test            # Build + 39 unit & integration tests (node:test)
npm run previews    # Regenerate SVG previews in docs/
```

---

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md)
- [Grammar Specification (`.sf`)](docs/GRAMMAR_SPEC.md)

---

## License

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](LICENSE) file for the full text.
