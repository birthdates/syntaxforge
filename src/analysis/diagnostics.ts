import type { Grammar, LRAutomaton, Token } from "../grammar/types.js";

/**
 * Tokenizes user input for parsing against a grammar.
 * Supports whitespace-delimited tokens, quoted literals (quotes stripped),
 * and greedy matching of known multi-character/punctuation terminals when
 * input is written compactly like `id+(num*id)`.
 */
export function tokenizeInput(input: string, grammar: Grammar): Token[] {
  const trimmed = input.trim();
  if (!trimmed) return [];

  const termSet = new Set(grammar.terminals);
  const sortedTerms = [...grammar.terminals].sort((a, b) => b.length - a.length);
  const tokens: Token[] = [];
  let i = 0;

  while (i < trimmed.length) {
    // Skip whitespace
    while (i < trimmed.length && /\s/.test(trimmed[i])) i++;
    if (i >= trimmed.length) break;

    const start = i;

    // Quoted token: "SELECT" or 'if'
    if (trimmed[i] === '"' || trimmed[i] === "'") {
      const q = trimmed[i++];
      let val = "";
      while (i < trimmed.length && trimmed[i] !== q) {
        if (trimmed[i] === "\\" && i + 1 < trimmed.length) {
          i++;
        }
        val += trimmed[i++];
      }
      if (i < trimmed.length && trimmed[i] === q) i++;
      tokens.push({ type: val, lexeme: val, position: start });
      continue;
    }

    // Try exact greedy match against non-alphanumeric terminals first (e.g. "(", "+", "!=", ",")
    let matchedPunct: string | undefined;
    for (const t of sortedTerms) {
      if (
        t.length > 0 &&
        !/^[A-Za-z0-9_]+$/.test(t) &&
        trimmed.startsWith(t, i)
      ) {
        matchedPunct = t;
        break;
      }
    }
    if (matchedPunct) {
      tokens.push({ type: matchedPunct, lexeme: matchedPunct, position: start });
      i += matchedPunct.length;
      continue;
    }

    // Read contiguous non-whitespace word up to next punctuation terminal
    let word = "";
    while (i < trimmed.length && !/\s/.test(trimmed[i])) {
      // Stop before a known punctuation terminal
      let stopsAtPunct = false;
      for (const t of sortedTerms) {
        if (t.length > 0 && !/^[A-Za-z0-9_]+$/.test(t) && trimmed.startsWith(t, i)) {
          stopsAtPunct = true;
          break;
        }
      }
      if (stopsAtPunct && word.length > 0) break;
      word += trimmed[i++];
    }

    if (word.length > 0) {
      const type = termSet.has(word) ? word : word;
      tokens.push({ type, lexeme: word, position: start });
    }
  }

  return tokens;
}

/**
 * Computes a shortest terminal string derivable from each nonterminal
 * using a fixed-point minimum-length relaxation (useful for conflict witnesses).
 */
export function computeShortestDerivations(grammar: Grammar): Map<string, string[]> {
  const ntSet = new Set(grammar.nonterminals);
  const shortest = new Map<string, string[]>();

  let changed = true;
  let guard = 0;
  while (changed && guard < 200) {
    changed = false;
    guard++;
    for (const p of grammar.productions) {
      let possible = true;
      const derived: string[] = [];
      for (const sym of p.rhs) {
        if (ntSet.has(sym)) {
          const sub = shortest.get(sym);
          if (!sub) {
            possible = false;
            break;
          }
          derived.push(...sub);
        } else {
          derived.push(sym);
        }
      }
      if (!possible) continue;
      const existing = shortest.get(p.lhs);
      if (!existing || derived.length < existing.length) {
        shortest.set(p.lhs, derived);
        changed = true;
      }
    }
  }

  return shortest;
}

/**
 * Finds a shortest concrete terminal prefix reaching a given LR automaton state
 * via BFS over the automaton transition graph.
 */
export function findStatePrefixCounterexample(
  automaton: LRAutomaton,
  targetStateId: number,
  lookahead?: string,
): string[] {
  const shortest = computeShortestDerivations(automaton.augmentedGrammar);
  const ntSet = new Set(automaton.augmentedGrammar.nonterminals);

  const visited = new Set<number>([0]);
  const queue: Array<{ stateId: number; symbols: string[] }> = [{ stateId: 0, symbols: [] }];

  while (queue.length > 0) {
    const { stateId, symbols } = queue.shift()!;
    if (stateId === targetStateId) {
      const expanded: string[] = [];
      for (const sym of symbols) {
        if (ntSet.has(sym)) {
          expanded.push(...(shortest.get(sym) ?? [sym]));
        } else {
          expanded.push(sym);
        }
      }
      if (lookahead && lookahead !== "$") {
        expanded.push(lookahead);
      }
      return expanded;
    }

    const state = automaton.states[stateId];
    if (!state) continue;
    for (const [sym, nextState] of state.transitions) {
      if (!visited.has(nextState)) {
        visited.add(nextState);
        queue.push({ stateId: nextState, symbols: [...symbols, sym] });
      }
    }
  }

  return lookahead && lookahead !== "$" ? [lookahead] : [];
}
