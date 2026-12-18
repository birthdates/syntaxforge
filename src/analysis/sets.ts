import {
  EOF_SYMBOL,
  EPSILON,
  type Grammar,
  type GrammarSets,
  type SetWitness,
} from "../grammar/types.js";

/**
 * Computes Nullable, FIRST, and FOLLOW sets for a grammar using
 * fixed-point iteration, recording provenance witnesses explaining
 * why each terminal belongs to each set.
 */
export function computeGrammarSets(grammar: Grammar): GrammarSets {
  const ntSet = new Set(grammar.nonterminals);
  const nullable = new Set<string>();
  const first = new Map<string, Set<string>>();
  const follow = new Map<string, Set<string>>();
  const firstWitnesses = new Map<string, SetWitness[]>();
  const followWitnesses = new Map<string, SetWitness[]>();

  for (const nt of grammar.nonterminals) {
    first.set(nt, new Set());
    follow.set(nt, new Set());
    firstWitnesses.set(nt, []);
    followWitnesses.set(nt, []);
  }
  for (const t of grammar.terminals) {
    first.set(t, new Set([t]));
  }

  const addFirst = (nt: string, term: string, reason: string, productionId?: number): boolean => {
    const set = first.get(nt)!;
    if (set.has(term)) return false;
    set.add(term);
    firstWitnesses.get(nt)!.push({ terminal: term, reason, productionId });
    return true;
  };

  const addFollow = (nt: string, term: string, reason: string, productionId?: number): boolean => {
    const set = follow.get(nt)!;
    if (set.has(term)) return false;
    set.add(term);
    followWitnesses.get(nt)!.push({ terminal: term, reason, productionId });
    return true;
  };

  // 1. Nullable fixed-point
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of grammar.productions) {
      if (nullable.has(p.lhs)) continue;
      if (p.rhs.every((sym) => nullable.has(sym))) {
        nullable.add(p.lhs);
        addFirst(
          p.lhs,
          EPSILON,
          p.rhs.length === 0
            ? `Direct ε-production: ${p.lhs} -> ε`
            : `All symbols in '${p.lhs} -> ${p.rhs.join(" ")}' are nullable`,
          p.id,
        );
        changed = true;
      }
    }
  }

  // 2. FIRST fixed-point
  changed = true;
  while (changed) {
    changed = false;
    for (const p of grammar.productions) {
      for (let i = 0; i < p.rhs.length; i++) {
        const sym = p.rhs[i];
        if (!ntSet.has(sym)) {
          if (addFirst(p.lhs, sym, `Leading terminal in '${p.lhs} -> ${p.rhs.join(" ")}'`, p.id)) {
            changed = true;
          }
          break;
        }
        for (const t of first.get(sym) ?? []) {
          if (t === EPSILON) continue;
          if (
            addFirst(
              p.lhs,
              t,
              `From FIRST(${sym}) via '${p.lhs} -> ${p.rhs.join(" ")}'`,
              p.id,
            )
          ) {
            changed = true;
          }
        }
        if (!nullable.has(sym)) break;
      }
    }
  }

  // 3. FOLLOW fixed-point
  if (follow.has(grammar.startSymbol)) {
    addFollow(grammar.startSymbol, EOF_SYMBOL, `End-of-input marker on start symbol '${grammar.startSymbol}'`);
  }

  changed = true;
  while (changed) {
    changed = false;
    for (const p of grammar.productions) {
      for (let i = 0; i < p.rhs.length; i++) {
        const sym = p.rhs[i];
        if (!ntSet.has(sym)) continue;

        let allRestNullable = true;
        for (let j = i + 1; j < p.rhs.length; j++) {
          const nextSym = p.rhs[j];
          const nextFirst = first.get(nextSym);
          if (nextFirst) {
            for (const t of nextFirst) {
              if (t === EPSILON) continue;
              if (
                addFollow(
                  sym,
                  t,
                  `From FIRST(${nextSym}) following '${sym}' in '${p.lhs} -> ${p.rhs.join(" ")}'`,
                  p.id,
                )
              ) {
                changed = true;
              }
            }
          } else {
            if (
              addFollow(
                sym,
                nextSym,
                `Terminal '${nextSym}' follows '${sym}' in '${p.lhs} -> ${p.rhs.join(" ")}'`,
                p.id,
              )
            ) {
              changed = true;
            }
          }

          if (!nullable.has(nextSym)) {
            allRestNullable = false;
            break;
          }
        }

        if (allRestNullable) {
          for (const t of follow.get(p.lhs) ?? []) {
            if (
              addFollow(
                sym,
                t,
                `From FOLLOW(${p.lhs}) at end of '${p.lhs} -> ${p.rhs.join(" ")}'`,
                p.id,
              )
            ) {
              changed = true;
            }
          }
        }
      }
    }
  }

  return {
    nullable,
    first,
    follow,
    firstWitnesses,
    followWitnesses,
  };
}

/**
 * Computes FIRST(α) for an arbitrary sequence of grammar symbols α.
 * Returns a Set containing terminals and optionally EPSILON if α =>* ε.
 */
export function firstOfSequence(sequence: string[], sets: GrammarSets): Set<string> {
  const result = new Set<string>();
  if (sequence.length === 0) {
    result.add(EPSILON);
    return result;
  }

  let allNullable = true;
  for (const sym of sequence) {
    const symFirst = sets.first.get(sym);
    if (symFirst) {
      for (const t of symFirst) {
        if (t !== EPSILON) result.add(t);
      }
      if (!sets.nullable.has(sym)) {
        allNullable = false;
        break;
      }
    } else {
      result.add(sym);
      allNullable = false;
      break;
    }
  }

  if (allNullable) {
    result.add(EPSILON);
  }
  return result;
}
