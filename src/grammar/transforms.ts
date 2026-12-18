import { rebuildGrammar } from "./parser.js";
import type { Grammar, GrammarTransformResult } from "./types.js";

/**
 * Eliminates direct and indirect left recursion using Paull's algorithm.
 */
export function eliminateLeftRecursion(grammar: Grammar): GrammarTransformResult {
  const log: string[] = [];
  let changed = false;

  const nonterminals = [...grammar.nonterminals];
  const prodsByLhs = new Map<string, string[][]>();
  for (const nt of nonterminals) {
    prodsByLhs.set(nt, []);
  }
  for (const p of grammar.productions) {
    if (!prodsByLhs.has(p.lhs)) {
      prodsByLhs.set(p.lhs, []);
      nonterminals.push(p.lhs);
    }
    prodsByLhs.get(p.lhs)!.push([...p.rhs]);
  }

  const usedNames = new Set(nonterminals);
  const freshName = (base: string): string => {
    let candidate = `${base}_tail`;
    let idx = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base}_tail${idx++}`;
    }
    usedNames.add(candidate);
    return candidate;
  };

  for (let i = 0; i < nonterminals.length; i++) {
    const ai = nonterminals[i];

    // Step 1: Substitute Ai -> Aj gamma for j < i
    for (let j = 0; j < i; j++) {
      const aj = nonterminals[j];
      const current = prodsByLhs.get(ai)!;
      const updated: string[][] = [];
      for (const rhs of current) {
        if (rhs.length > 0 && rhs[0] === aj) {
          const gamma = rhs.slice(1);
          changed = true;
          log.push(`Expanded '${ai} -> ${aj} ${gamma.join(" ")}' using rules of '${aj}'.`);
          for (const delta of prodsByLhs.get(aj)!) {
            updated.push([...delta, ...gamma]);
          }
        } else {
          updated.push(rhs);
        }
      }
      prodsByLhs.set(ai, updated);
    }

    // Step 2: Eliminate direct left recursion on Ai
    const rules = prodsByLhs.get(ai)!;
    const recursive: string[][] = [];
    const nonRecursive: string[][] = [];
    for (const rhs of rules) {
      if (rhs.length > 0 && rhs[0] === ai) {
        recursive.push(rhs.slice(1));
      } else {
        nonRecursive.push(rhs);
      }
    }

    if (recursive.length > 0) {
      changed = true;
      const tail = freshName(ai);
      log.push(`Eliminated direct left recursion on '${ai}' using helper '${tail}'.`);

      const newAiRules: string[][] = nonRecursive.map((beta) => [...beta, tail]);
      const newTailRules: string[][] = recursive.map((alpha) => [...alpha, tail]);
      newTailRules.push([]); // epsilon

      prodsByLhs.set(ai, newAiRules);
      prodsByLhs.set(tail, newTailRules);
    }
  }

  if (!changed) {
    return {
      grammar,
      changed: false,
      log: ["No left recursion detected; grammar unchanged."],
    };
  }

  const allProductions: Array<{ lhs: string; rhs: string[] }> = [];
  for (const [lhs, rhss] of prodsByLhs) {
    for (const rhs of rhss) {
      allProductions.push({ lhs, rhs });
    }
  }

  return {
    grammar: rebuildGrammar(
      grammar.name,
      grammar.startSymbol,
      allProductions,
      grammar.declaredTokens,
    ),
    changed: true,
    log,
  };
}

/**
 * Performs iterative left factoring to extract longest common prefixes
 * shared by multiple alternatives of the same nonterminal.
 */
export function leftFactor(grammar: Grammar): GrammarTransformResult {
  const log: string[] = [];
  let changed = false;

  const prodsByLhs = new Map<string, string[][]>();
  const usedNames = new Set(grammar.nonterminals);
  for (const nt of grammar.nonterminals) {
    prodsByLhs.set(nt, []);
  }
  for (const p of grammar.productions) {
    if (!prodsByLhs.has(p.lhs)) {
      prodsByLhs.set(p.lhs, []);
      usedNames.add(p.lhs);
    }
    prodsByLhs.get(p.lhs)!.push([...p.rhs]);
  }

  const freshName = (base: string): string => {
    let candidate = `${base}_opt`;
    let idx = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base}_opt${idx++}`;
    }
    usedNames.add(candidate);
    return candidate;
  };

  let passChanged = true;
  let guard = 0;
  while (passChanged && guard < 100) {
    passChanged = false;
    guard++;

    for (const [lhs, rhss] of [...prodsByLhs.entries()]) {
      if (rhss.length < 2) continue;

      // Group alternatives by their first symbol
      const groups = new Map<string, string[][]>();
      for (const rhs of rhss) {
        if (rhs.length === 0) continue;
        const first = rhs[0];
        if (!groups.has(first)) groups.set(first, []);
        groups.get(first)!.push(rhs);
      }

      const factorEntry = [...groups.entries()].find(([, g]) => g.length >= 2);
      if (!factorEntry) continue;

      const [firstSym, group] = factorEntry;
      // Compute longest common prefix across the group
      const prefix: string[] = [firstSym];
      let k = 1;
      while (true) {
        const candidate = group[0][k];
        if (candidate === undefined) break;
        if (group.every((rhs) => rhs[k] === candidate)) {
          prefix.push(candidate);
          k++;
        } else {
          break;
        }
      }

      const helper = freshName(lhs);
      const groupSet = new Set(group);
      const remaining = rhss.filter((rhs) => !groupSet.has(rhs));
      remaining.push([...prefix, helper]);

      const factoredTails = group.map((rhs) => rhs.slice(prefix.length));
      prodsByLhs.set(lhs, remaining);
      prodsByLhs.set(helper, factoredTails);

      log.push(
        `Factored common prefix '${prefix.join(" ")}' from '${lhs}' into '${helper}'.`,
      );
      changed = true;
      passChanged = true;
      break;
    }
  }

  if (!changed) {
    return {
      grammar,
      changed: false,
      log: ["No common prefixes found; grammar unchanged."],
    };
  }

  const allProductions: Array<{ lhs: string; rhs: string[] }> = [];
  for (const [lhs, rhss] of prodsByLhs) {
    for (const rhs of rhss) {
      allProductions.push({ lhs, rhs });
    }
  }

  return {
    grammar: rebuildGrammar(
      grammar.name,
      grammar.startSymbol,
      allProductions,
      grammar.declaredTokens,
    ),
    changed: true,
    log,
  };
}
