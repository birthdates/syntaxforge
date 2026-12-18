import type { Diagnostic, Grammar, GrammarValidationResult } from "./types.js";

/**
 * Performs comprehensive static validation on a context-free grammar:
 * - Missing start symbol definition
 * - Unreachable nonterminals
 * - Unproductive nonterminals (cannot derive any terminal string)
 * - Direct & indirect left recursion
 * - Unit cycles (A =>+ A)
 * - Duplicate productions
 */
export function validateGrammar(grammar: Grammar): GrammarValidationResult {
  const diagnostics: Diagnostic[] = [];
  const ntSet = new Set(grammar.nonterminals);

  const prodsByLhs = new Map<string, typeof grammar.productions>();
  for (const nt of grammar.nonterminals) prodsByLhs.set(nt, []);
  for (const p of grammar.productions) {
    if (!prodsByLhs.has(p.lhs)) prodsByLhs.set(p.lhs, []);
    prodsByLhs.get(p.lhs)!.push(p);
  }

  // 1. Check start symbol has productions
  if (!prodsByLhs.has(grammar.startSymbol) || prodsByLhs.get(grammar.startSymbol)!.length === 0) {
    diagnostics.push({
      code: "E_MISSING_START",
      severity: "error",
      symbol: grammar.startSymbol,
      message: `Start symbol '${grammar.startSymbol}' has no productions.`,
      suggestion: `Define at least one rule for '${grammar.startSymbol}'.`,
    });
  }

  // 2. Duplicate production detection
  const seenProds = new Set<string>();
  for (const p of grammar.productions) {
    const key = `${p.lhs} -> ${p.rhs.join("\u0001")}`;
    if (seenProds.has(key)) {
      diagnostics.push({
        code: "W_DUPLICATE_RULE",
        severity: "warning",
        symbol: p.lhs,
        productionId: p.id,
        loc: p.loc,
        message: `Duplicate production '${p.lhs} -> ${p.rhs.length ? p.rhs.join(" ") : "ε"}'.`,
        suggestion: "Remove the redundant alternative.",
      });
    } else {
      seenProds.add(key);
    }
  }

  // 3. Reachability BFS from startSymbol
  const reachable = new Set<string>();
  const queue: string[] = [grammar.startSymbol];
  reachable.add(grammar.startSymbol);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const p of prodsByLhs.get(cur) ?? []) {
      for (const sym of p.rhs) {
        if (ntSet.has(sym) && !reachable.has(sym)) {
          reachable.add(sym);
          queue.push(sym);
        }
      }
    }
  }

  const unreachableNonterminals = grammar.nonterminals.filter((nt) => !reachable.has(nt));
  for (const nt of unreachableNonterminals) {
    diagnostics.push({
      code: "W_UNREACHABLE",
      severity: "warning",
      symbol: nt,
      message: `Nonterminal '${nt}' is unreachable from start symbol '${grammar.startSymbol}'.`,
      suggestion: `Reference '${nt}' in a reachable rule or remove it.`,
    });
  }

  // 4. Productivity fixed-point (can derive a string of terminals / epsilon)
  const productive = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of grammar.productions) {
      if (productive.has(p.lhs)) continue;
      const allProductive = p.rhs.every((sym) => !ntSet.has(sym) || productive.has(sym));
      if (allProductive) {
        productive.add(p.lhs);
        changed = true;
      }
    }
  }

  const unproductiveNonterminals = grammar.nonterminals.filter((nt) => !productive.has(nt));
  for (const nt of unproductiveNonterminals) {
    diagnostics.push({
      code: "E_UNPRODUCTIVE",
      severity: "error",
      symbol: nt,
      message: `Nonterminal '${nt}' cannot derive any finite terminal string.`,
      suggestion: `Add a terminating base case for '${nt}'.`,
    });
  }

  // 5. Nullable helper for indirect left recursion
  const nullable = new Set<string>();
  changed = true;
  while (changed) {
    changed = false;
    for (const p of grammar.productions) {
      if (nullable.has(p.lhs)) continue;
      if (p.rhs.every((sym) => nullable.has(sym))) {
        nullable.add(p.lhs);
        changed = true;
      }
    }
  }

  // 6. Direct & indirect left recursion via leftmost-derivable nonterminal graph
  const leftEdge = new Map<string, Set<string>>();
  for (const nt of grammar.nonterminals) leftEdge.set(nt, new Set());
  for (const p of grammar.productions) {
    for (const sym of p.rhs) {
      if (ntSet.has(sym)) {
        leftEdge.get(p.lhs)!.add(sym);
      }
      if (!nullable.has(sym)) break;
    }
  }

  const directLeftRecursive: string[] = [];
  const indirectLeftRecursive: string[] = [];

  for (const nt of grammar.nonterminals) {
    const isDirect = (prodsByLhs.get(nt) ?? []).some((p) => {
      for (const sym of p.rhs) {
        if (sym === nt) return true;
        if (!nullable.has(sym)) return false;
      }
      return false;
    });

    if (isDirect) {
      directLeftRecursive.push(nt);
      diagnostics.push({
        code: "W_LEFT_RECURSION_DIRECT",
        severity: "warning",
        symbol: nt,
        message: `Nonterminal '${nt}' has direct left recursion.`,
        suggestion: "LL(1) parsers cannot handle left recursion. Use left-recursion elimination or switch to SLR(1)/Earley.",
      });
      continue;
    }

    // BFS to see if nt reaches itself through left edges
    const visited = new Set<string>();
    const stack = [...(leftEdge.get(nt) ?? [])];
    let reachesSelf = false;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === nt) {
        reachesSelf = true;
        break;
      }
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of leftEdge.get(cur) ?? []) {
        stack.push(nxt);
      }
    }

    if (reachesSelf) {
      indirectLeftRecursive.push(nt);
      diagnostics.push({
        code: "W_LEFT_RECURSION_INDIRECT",
        severity: "warning",
        symbol: nt,
        message: `Nonterminal '${nt}' has indirect left recursion.`,
        suggestion: "Apply indirect left-recursion elimination before building an LL(1) table.",
      });
    }
  }

  // 7. Unit cycles (A -> B -> ... -> A where rhs is a single nonterminal)
  const unitEdge = new Map<string, Set<string>>();
  for (const nt of grammar.nonterminals) unitEdge.set(nt, new Set());
  for (const p of grammar.productions) {
    if (p.rhs.length === 1 && ntSet.has(p.rhs[0])) {
      unitEdge.get(p.lhs)!.add(p.rhs[0]);
    }
  }

  const unitCycles: string[][] = [];
  const seenCycleKeys = new Set<string>();
  const findCycle = (start: string, cur: string, path: string[], visited: Set<string>): void => {
    for (const nxt of unitEdge.get(cur) ?? []) {
      if (nxt === start) {
        const canonical = [...path].sort().join("->");
        if (!seenCycleKeys.has(canonical)) {
          seenCycleKeys.add(canonical);
          unitCycles.push([...path, start]);
        }
      } else if (!visited.has(nxt)) {
        visited.add(nxt);
        path.push(nxt);
        findCycle(start, nxt, path, visited);
        path.pop();
        visited.delete(nxt);
      }
    }
  };
  for (const nt of grammar.nonterminals) {
    findCycle(nt, nt, [nt], new Set([nt]));
  }
  for (const cycle of unitCycles) {
    diagnostics.push({
      code: "E_UNIT_CYCLE",
      severity: "error",
      symbol: cycle[0],
      message: `Unit derivation cycle detected: ${cycle.join(" -> ")}.`,
      suggestion: "Break the cycle to prevent infinite ambiguity.",
    });
  }

  const hasEpsilonProductions = grammar.productions.some((p) => p.rhs.length === 0);
  const valid = !diagnostics.some((d) => d.severity === "error");

  return {
    valid,
    diagnostics,
    unreachableNonterminals,
    unproductiveNonterminals,
    leftRecursiveNonterminals: [...directLeftRecursive, ...indirectLeftRecursive],
    directLeftRecursive,
    indirectLeftRecursive,
    unitCycles,
    hasEpsilonProductions,
  };
}
