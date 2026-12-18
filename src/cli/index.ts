#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  computeGrammarSets,
  eliminateLeftRecursion,
  exportAnalysisJson,
  exportAutomatonDot,
  formatGrammar,
  formatProduction,
  generateTypeScriptLL1Parser,
  GRAMMAR_PRESETS,
  leftFactor,
  parseEarley,
  parseGrammar,
  parseLL1,
  parseSLR1,
  renderAutomatonSvg,
  renderParseTreeSvg,
  renderRailroadSvg,
  validateGrammar,
  buildLL1Table,
  buildLR0Automaton,
  buildSLR1Table,
} from "../index.js";
import { startStudioServer } from "../web/server.js";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = {
  reset: useColor ? "\x1b[0m" : "",
  bold: useColor ? "\x1b[1m" : "",
  dim: useColor ? "\x1b[2m" : "",
  red: useColor ? "\x1b[31m" : "",
  green: useColor ? "\x1b[32m" : "",
  yellow: useColor ? "\x1b[33m" : "",
  blue: useColor ? "\x1b[34m" : "",
  cyan: useColor ? "\x1b[36m" : "",
};

function printHelp(): void {
  console.log(`
${c.bold}${c.cyan}SyntaxForge${c.reset} — Context-Free Grammar & Parser Workbench

${c.bold}USAGE${c.reset}
  syntaxforge <command> [options]

${c.bold}COMMANDS${c.reset}
  analyze <file>              Analyze grammar: validation, FIRST/FOLLOW, LL(1) & SLR(1)
  check   <file> [--strict]   Verify grammar for CI (non-zero exit on errors/conflicts)
  parse   <file> --input <t>  Parse input tokens with --engine ll1|slr1|earley
  transform <file>            Apply --elim-lr and/or --left-factor and print BNF
  diagram <file>              Generate SVG (--kind railroad|automaton|tree) or DOT
  export  <file>              Export JSON report or standalone TypeScript LL(1) parser
  presets                     List built-in example grammars
  serve   [--port 4173]       Launch the interactive web studio

${c.bold}OPTIONS${c.reset}
  --json                      Emit machine-readable JSON output
  --engine <ll1|slr1|earley>  Select parsing engine (default: earley)
  --kind <railroad|automaton> Diagram type (default: railroad)
  --format <json|ts|dot|svg>  Output format for export/diagram
  --input "<tokens>"          Input token sequence to parse
  --out <path>                Write output to a file instead of stdout
  --strict                    In 'check', fail if grammar has LL(1) or SLR(1) conflicts
  --allow-conflicts           In 'parse' with slr1, resolve shift/reduce by shifting
  -h, --help                  Show this help message
`);
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function loadGrammarFromFile(filePath: string) {
  const abs = resolve(filePath);
  const content = readFileSync(abs, "utf8");
  return parseGrammar(content, filePath);
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.length === 0 || hasFlag(args, "-h") || hasFlag(args, "--help")) {
    printHelp();
    process.exit(0);
  }

  const command = args[0];
  const rest = args.slice(1);

  if (command === "presets") {
    for (const p of GRAMMAR_PRESETS) {
      console.log(`${c.cyan}${p.id.padEnd(16)}${c.reset} ${c.bold}${p.label}${c.reset}`);
      console.log(`                 ${c.dim}${p.description}${c.reset}`);
    }
    return;
  }

  if (command === "serve") {
    const port = Number(getFlagValue(rest, "--port") ?? 4173);
    startStudioServer(port);
    return;
  }

  const filePath = rest.find((a) => !a.startsWith("-"));
  if (!filePath) {
    console.error(`${c.red}Error:${c.reset} Missing grammar file path for '${command}'.`);
    process.exit(1);
  }

  const outPath = getFlagValue(rest, "--out");
  const emit = (text: string): void => {
    if (outPath) {
      writeFileSync(resolve(outPath), text, "utf8");
      console.log(`${c.green}Wrote${c.reset} ${outPath}`);
    } else {
      process.stdout.write(text.endsWith("\n") ? text : text + "\n");
    }
  };

  try {
    const grammar = loadGrammarFromFile(filePath);

    if (command === "analyze") {
      if (hasFlag(rest, "--json")) {
        emit(exportAnalysisJson(grammar));
        return;
      }

      const validation = validateGrammar(grammar);
      const sets = computeGrammarSets(grammar);
      const ll1 = buildLL1Table(grammar, sets);
      const slr = buildSLR1Table(grammar);

      console.log(`${c.bold}${c.cyan}=== SyntaxForge Analysis: ${grammar.name} ===${c.reset}`);
      console.log(
        `Start: ${c.bold}${grammar.startSymbol}${c.reset} | ` +
          `Nonterminals: ${grammar.nonterminals.length} | ` +
          `Terminals: ${grammar.terminals.length} | ` +
          `Productions: ${grammar.productions.length}`,
      );
      console.log(
        `LL(1): ${ll1.isLL1 ? `${c.green}PASS${c.reset}` : `${c.red}CONFLICT (${ll1.conflicts.length})${c.reset}`}  |  ` +
          `SLR(1): ${slr.isSLR1 ? `${c.green}PASS (${slr.automaton.states.length} states)${c.reset}` : `${c.yellow}CONFLICT (${slr.conflicts.length})${c.reset}`}`,
      );

      if (validation.diagnostics.length > 0) {
        console.log(`\n${c.bold}Diagnostics:${c.reset}`);
        for (const d of validation.diagnostics) {
          const color = d.severity === "error" ? c.red : c.yellow;
          console.log(`  ${color}[${d.code}]${c.reset} ${d.message}`);
        }
      }

      console.log(`\n${c.bold}FIRST / FOLLOW Sets:${c.reset}`);
      for (const nt of grammar.nonterminals) {
        const first = [...(sets.first.get(nt) ?? [])].join(", ");
        const follow = [...(sets.follow.get(nt) ?? [])].join(", ");
        const nFlag = sets.nullable.has(nt) ? ` ${c.dim}(nullable)${c.reset}` : "";
        console.log(`  ${c.cyan}${nt}${c.reset}${nFlag}`);
        console.log(`    FIRST : { ${first} }`);
        console.log(`    FOLLOW: { ${follow} }`);
      }

      if (slr.conflicts.length > 0) {
        console.log(`\n${c.bold}${c.red}SLR(1) Conflicts:${c.reset}`);
        for (const conf of slr.conflicts) {
          const witness = conf.counterexample?.length
            ? ` | witness: ${conf.counterexample.join(" ")}`
            : "";
          console.log(
            `  State I${conf.stateId} on '${conf.terminal}': ${conf.kind}${witness}`,
          );
        }
      }
      return;
    }

    if (command === "check") {
      const validation = validateGrammar(grammar);
      const ll1 = buildLL1Table(grammar);
      const slr = buildSLR1Table(grammar);
      const strict = hasFlag(rest, "--strict");
      const failed = !validation.valid || (strict && (!ll1.isLL1 || !slr.isSLR1));

      if (hasFlag(rest, "--json")) {
        emit(
          JSON.stringify(
            {
              valid: validation.valid,
              ll1: ll1.isLL1,
              slr1: slr.isSLR1,
              diagnostics: validation.diagnostics,
              ll1Conflicts: ll1.conflicts.length,
              slr1Conflicts: slr.conflicts.length,
            },
            null,
            2,
          ),
        );
      } else {
        const status = failed ? `${c.red}FAIL${c.reset}` : `${c.green}PASS${c.reset}`;
        console.log(
          `${status} ${grammar.name} — valid=${validation.valid}, LL(1)=${ll1.isLL1}, SLR(1)=${slr.isSLR1}`,
        );
        for (const d of validation.diagnostics) {
          console.log(`  [${d.severity.toUpperCase()}] ${d.code}: ${d.message}`);
        }
      }
      process.exit(failed ? 1 : 0);
    }

    if (command === "parse") {
      const input = getFlagValue(rest, "--input") ?? "";
      const engine = (getFlagValue(rest, "--engine") ?? "earley").toLowerCase();
      const allowConflicts = hasFlag(rest, "--allow-conflicts");

      const result =
        engine === "ll1"
          ? parseLL1(grammar, input)
          : engine === "slr1"
            ? parseSLR1(grammar, input, undefined, allowConflicts)
            : parseEarley(grammar, input);

      if (hasFlag(rest, "--json")) {
        emit(JSON.stringify(result, null, 2));
        process.exit(result.accepted ? 0 : 1);
      }

      console.log(
        `${c.bold}${result.engine}${c.reset}: ${result.accepted ? `${c.green}ACCEPTED${c.reset}` : `${c.red}REJECTED${c.reset}`}` +
          (result.ambiguous ? ` ${c.yellow}(AMBIGUOUS: ${result.parseCount}+ parses)${c.reset}` : ""),
      );
      if (result.error) {
        console.log(`${c.red}${result.error}${c.reset}`);
      }
      console.log(`\n${c.bold}Trace (${result.steps.length} steps):${c.reset}`);
      for (const s of result.steps.slice(0, 40)) {
        const actColor = s.error ? c.red : s.action === "ACCEPT" ? c.green : c.cyan;
        console.log(
          `  ${String(s.step).padStart(3)}. ${actColor}${s.action.padEnd(7)}${c.reset} ${s.detail}`,
        );
      }
      process.exit(result.accepted ? 0 : 1);
    }

    if (command === "transform") {
      let current = grammar;
      const logs: string[] = [];
      if (hasFlag(rest, "--elim-lr") || (!hasFlag(rest, "--left-factor"))) {
        const res = eliminateLeftRecursion(current);
        current = res.grammar;
        logs.push(...res.log);
      }
      if (hasFlag(rest, "--left-factor")) {
        const res = leftFactor(current);
        current = res.grammar;
        logs.push(...res.log);
      }
      if (!outPath && !hasFlag(rest, "--quiet")) {
        for (const l of logs) {
          console.error(`${c.dim}# ${l}${c.reset}`);
        }
      }
      emit(formatGrammar(current));
      return;
    }

    if (command === "diagram") {
      const kind = (getFlagValue(rest, "--kind") ?? "railroad").toLowerCase();
      const format = (getFlagValue(rest, "--format") ?? "svg").toLowerCase();

      if (kind === "railroad") {
        emit(renderRailroadSvg(grammar));
        return;
      }
      if (kind === "automaton") {
        if (format === "dot") {
          emit(exportAutomatonDot(buildLR0Automaton(grammar)));
        } else {
          const slr = buildSLR1Table(grammar);
          const conflictStates = new Set(slr.conflicts.map((x) => x.stateId));
          emit(renderAutomatonSvg(slr.automaton, conflictStates));
        }
        return;
      }
      if (kind === "tree") {
        const input = getFlagValue(rest, "--input") ?? "";
        const res = parseEarley(grammar, input);
        if (!res.accepted || !res.tree) {
          console.error(`${c.red}Cannot render tree:${c.reset} ${res.error ?? "Parse failed."}`);
          process.exit(1);
        }
        emit(renderParseTreeSvg(res.tree, `${grammar.name} — Parse Tree`));
        return;
      }

      console.error(`${c.red}Unknown diagram kind:${c.reset} ${kind}`);
      process.exit(1);
    }

    if (command === "export") {
      const format = (getFlagValue(rest, "--format") ?? "json").toLowerCase();
      if (format === "ts") {
        emit(generateTypeScriptLL1Parser(grammar));
      } else if (format === "dot") {
        emit(exportAutomatonDot(buildLR0Automaton(grammar)));
      } else {
        emit(exportAnalysisJson(grammar));
      }
      return;
    }

    console.error(`${c.red}Unknown command:${c.reset} ${command}`);
    printHelp();
    process.exit(1);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${c.red}Error:${c.reset} ${message}`);
    process.exit(1);
  }
}

void formatProduction;
main();
