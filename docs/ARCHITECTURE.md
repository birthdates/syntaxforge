# SyntaxForge Architecture

SyntaxForge is organized as a modular, zero-runtime-dependency TypeScript compiler workbench. Every layer communicates through clean, immutable-friendly data structures defined in `src/grammar/types.ts`.

```text
src/
├── grammar/      # BNF/EBNF lexer, parser, validator, transforms, presets
├── analysis/     # Nullable/FIRST/FOLLOW with witnesses, shortest derivations, tokenizer
├── engines/      # LL(1), LR(0)/SLR(1), and Earley (with ambiguity extraction)
├── codegen/      # JSON report, Graphviz DOT, standalone TS parser, SVG renderers
├── cli/          # Zero-dependency Node.js CLI with CI exit codes
├── web/          # Local HTTP server + interactive browser studio (no bundler)
└── index.ts      # Public library API
```

## Design Principles

1. **Zero Runtime Dependencies**: The core engine, CLI, SVG renderers, and web studio server use only the TypeScript standard library and Node.js built-ins.
2. **Desugaring First**: EBNF operators (`?`, `*`, `+`, grouping) are lowered into standard BNF productions during parsing so LL(1), LR(0)/SLR(1), and Earley all share the exact same canonical IR.
3. **Explainable Diagnostics**:
   - `FIRST` and `FOLLOW` sets record **provenance witnesses** describing which production added each terminal.
   - `SLR(1)` conflicts compute a **shortest prefix counterexample** by running BFS over the LR(0) automaton graph and expanding nonterminals with minimum-length derivations.
   - The `Earley` engine detects **ambiguity** directly by reconstructing multiple distinct parse trees from the completed chart.
4. **Uniform Engine Contract**: All three parsing engines return a unified `ParseResult` containing `accepted`, `steps`, `tree`, and diagnostic metadata.
