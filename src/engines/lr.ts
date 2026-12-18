import { findStatePrefixCounterexample, tokenizeInput } from "../analysis/diagnostics.js";
import { computeGrammarSets } from "../analysis/sets.js";
import { rebuildGrammar } from "../grammar/parser.js";
import {
  AUGMENTED_SUFFIX,
  EOF_SYMBOL,
  EPSILON,
  type Grammar,
  type LRAction,
  type LRAutomaton,
  type LRConflict,
  type LRItem,
  type LRState,
  type ParseResult,
  type ParseTraceStep,
  type ParseTreeNode,
  type SLR1Table,
} from "../grammar/types.js";

function itemKey(item: LRItem): string {
  return `${item.productionId}:${item.dot}`;
}

function itemSetKey(items: LRItem[]): string {
  return items
    .map(itemKey)
    .sort()
    .join("|");
}

function augmentGrammar(grammar: Grammar): Grammar {
  let augStart = `${grammar.startSymbol}${AUGMENTED_SUFFIX}`;
  const existing = new Set([...grammar.nonterminals, ...grammar.terminals]);
  while (existing.has(augStart)) {
    augStart += AUGMENTED_SUFFIX;
  }
  const raw = [
    { lhs: augStart, rhs: [grammar.startSymbol], synthetic: true },
    ...grammar.productions.map((p) => ({ lhs: p.lhs, rhs: [...p.rhs], loc: p.loc, synthetic: p.synthetic })),
  ];
  return rebuildGrammar(grammar.name, augStart, raw, grammar.declaredTokens);
}

function closure(items: LRItem[], grammar: Grammar): LRItem[] {
  const ntSet = new Set(grammar.nonterminals);
  const result = new Map<string, LRItem>();
  const queue: LRItem[] = [];

  for (const it of items) {
    const k = itemKey(it);
    if (!result.has(k)) {
      result.set(k, it);
      queue.push(it);
    }
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const prod = grammar.productions[cur.productionId];
    const nextSym = prod.rhs[cur.dot];
    if (!nextSym || !ntSet.has(nextSym)) continue;

    for (const p of grammar.productions) {
      if (p.lhs !== nextSym) continue;
      const newItem: LRItem = { productionId: p.id, dot: 0 };
      const k = itemKey(newItem);
      if (!result.has(k)) {
        result.set(k, newItem);
        queue.push(newItem);
      }
    }
  }

  return [...result.values()].sort((a, b) =>
    a.productionId !== b.productionId ? a.productionId - b.productionId : a.dot - b.dot,
  );
}

function gotoItems(items: LRItem[], symbol: string, grammar: Grammar): LRItem[] {
  const moved: LRItem[] = [];
  for (const it of items) {
    const prod = grammar.productions[it.productionId];
    if (prod.rhs[it.dot] === symbol) {
      moved.push({ productionId: it.productionId, dot: it.dot + 1 });
    }
  }
  return moved.length > 0 ? closure(moved, grammar) : [];
}

/**
 * Constructs the canonical LR(0) collection of item sets and
 * transition automaton for a grammar.
 */
export function buildLR0Automaton(grammar: Grammar): LRAutomaton {
  const augmentedGrammar = augmentGrammar(grammar);
  const symbols = [
    ...augmentedGrammar.terminals,
    ...augmentedGrammar.nonterminals.filter((nt) => nt !== augmentedGrammar.startSymbol),
  ];

  const startItems = closure([{ productionId: 0, dot: 0 }], augmentedGrammar);
  const states: LRState[] = [];
  const stateMap = new Map<string, number>();

  const registerState = (items: LRItem[]): number => {
    const key = itemSetKey(items);
    const existing = stateMap.get(key);
    if (existing !== undefined) return existing;
    const id = states.length;
    stateMap.set(key, id);
    states.push({ id, items, transitions: new Map() });
    return id;
  };

  registerState(startItems);

  for (let i = 0; i < states.length; i++) {
    const state = states[i];
    for (const sym of symbols) {
      const next = gotoItems(state.items, sym, augmentedGrammar);
      if (next.length === 0) continue;
      const targetId = registerState(next);
      state.transitions.set(sym, targetId);
    }
  }

  return {
    augmentedGrammar,
    states,
    symbols,
  };
}

/**
 * Formats an LR item as a readable dotted production string (e.g., `E -> E • "+" T`).
 */
export function formatLRItem(item: LRItem, grammar: Grammar): string {
  const p = grammar.productions[item.productionId];
  const parts = [...p.rhs];
  if (parts.length === 0) {
    return `${p.lhs} -> • ${EPSILON}`;
  }
  parts.splice(item.dot, 0, "•");
  return `${p.lhs} -> ${parts.join(" ")}`;
}

/**
 * Builds an SLR(1) ACTION/GOTO parsing table from a grammar,
 * detecting all shift/reduce and reduce/reduce conflicts with
 * shortest counterexample prefixes.
 */
export function buildSLR1Table(grammar: Grammar): SLR1Table {
  const automaton = buildLR0Automaton(grammar);
  const aug = automaton.augmentedGrammar;
  const sets = computeGrammarSets(aug);
  const termSet = new Set(aug.terminals);
  const terminals = [...aug.terminals, EOF_SYMBOL];
  const nonterminals = aug.nonterminals.filter((nt) => nt !== aug.startSymbol);

  const action = new Map<number, Map<string, LRAction[]>>();
  const goto = new Map<number, Map<string, number>>();

  const addAction = (stateId: number, term: string, act: LRAction): void => {
    if (!action.has(stateId)) action.set(stateId, new Map());
    const row = action.get(stateId)!;
    if (!row.has(term)) row.set(term, []);
    const list = row.get(term)!;
    const dup = list.some((a) => {
      if (a.type !== act.type) return false;
      if (a.type === "shift" && act.type === "shift") return a.state === act.state;
      if (a.type === "reduce" && act.type === "reduce") return a.productionId === act.productionId;
      return true;
    });
    if (!dup) list.push(act);
  };

  for (const state of automaton.states) {
    action.set(state.id, new Map());
    goto.set(state.id, new Map());

    // Shift & GOTO transitions
    for (const [sym, targetId] of state.transitions) {
      if (termSet.has(sym)) {
        addAction(state.id, sym, { type: "shift", state: targetId });
      } else if (sym !== aug.startSymbol) {
        goto.get(state.id)!.set(sym, targetId);
      }
    }

    // Reduce & Accept items
    for (const item of state.items) {
      const prod = aug.productions[item.productionId];
      if (item.dot !== prod.rhs.length) continue;

      if (prod.id === 0) {
        addAction(state.id, EOF_SYMBOL, { type: "accept" });
      } else {
        for (const followTerm of sets.follow.get(prod.lhs) ?? []) {
          addAction(state.id, followTerm, { type: "reduce", productionId: prod.id });
        }
      }
    }
  }

  const conflicts: LRConflict[] = [];
  for (const [stateId, row] of action) {
    for (const [terminal, acts] of row) {
      if (acts.length > 1) {
        const hasShift = acts.some((a) => a.type === "shift");
        const kind: LRConflict["kind"] = hasShift ? "shift/reduce" : "reduce/reduce";
        const counterexample = findStatePrefixCounterexample(automaton, stateId, terminal);
        conflicts.push({
          stateId,
          terminal,
          actions: acts,
          kind,
          counterexample,
        });
      }
    }
  }

  return {
    automaton,
    terminals,
    nonterminals,
    action,
    goto,
    conflicts,
    isSLR1: conflicts.length === 0,
  };
}

/**
 * Parses an input string using the SLR(1) shift-reduce parser.
 * For grammars with shift/reduce conflicts, records a warning step and
 * prefers shift (standard Yacc/Bison behavior) so users can still inspect traces.
 */
export function parseSLR1(
  grammar: Grammar,
  input: string,
  precomputedTable?: SLR1Table,
  allowConflictResolution = false,
): ParseResult {
  const table = precomputedTable ?? buildSLR1Table(grammar);
  const aug = table.automaton.augmentedGrammar;
  const tokens = tokenizeInput(input, grammar);
  const steps: ParseTraceStep[] = [];

  if (!table.isSLR1 && !allowConflictResolution) {
    return {
      engine: "SLR(1)",
      accepted: false,
      inputTokens: tokens,
      steps: [
        {
          step: 0,
          stack: ["0"],
          remainingInput: [...tokens.map((t) => t.type), EOF_SYMBOL],
          action: "ERROR",
          detail: `Grammar is not SLR(1) (${table.conflicts.length} conflict${table.conflicts.length === 1 ? "" : "s"}). Inspect conflicts or use Earley.`,
          error: true,
        },
      ],
      error: `Grammar has ${table.conflicts.length} SLR(1) conflict(s).`,
    };
  }

  let nodeCounter = 0;
  const stateStack: number[] = [0];
  const nodeStack: ParseTreeNode[] = [];
  const inputQueue = [...tokens.map((t) => t.type), EOF_SYMBOL];
  let cursor = 0;
  let stepNum = 0;
  const maxSteps = Math.max(500, tokens.length * 50 + 100);

  while (stepNum < maxSteps) {
    stepNum++;
    const stateId = stateStack[stateStack.length - 1];
    const lookahead = inputQueue[cursor];
    const stackView = stateStack.map(String);
    const inputView = inputQueue.slice(cursor);

    const actions = table.action.get(stateId)?.get(lookahead);
    if (!actions || actions.length === 0) {
      const expected = [...(table.action.get(stateId)?.keys() ?? [])];
      const msg = `Unexpected token '${lookahead}' in state I${stateId}. Expected one of: ${expected.join(", ") || "∅"}.`;
      steps.push({
        step: stepNum,
        stack: stackView,
        remainingInput: inputView,
        action: "ERROR",
        detail: msg,
        error: true,
      });
      return {
        engine: "SLR(1)",
        accepted: false,
        inputTokens: tokens,
        steps,
        error: msg,
      };
    }

    // Choose action (prefer shift if conflict resolution enabled)
    let chosen = actions[0];
    if (actions.length > 1) {
      chosen = actions.find((a) => a.type === "shift") ?? actions[0];
    }

    if (chosen.type === "accept") {
      steps.push({
        step: stepNum,
        stack: stackView,
        remainingInput: inputView,
        action: "ACCEPT",
        detail: "Input accepted by SLR(1) automaton.",
      });
      return {
        engine: "SLR(1)",
        accepted: true,
        inputTokens: tokens,
        steps,
        tree: nodeStack[0],
      };
    }

    if (chosen.type === "shift") {
      const leaf: ParseTreeNode = {
        id: `n${++nodeCounter}`,
        symbol: lookahead,
        kind: "terminal",
        value: tokens[cursor]?.lexeme ?? lookahead,
        children: [],
      };
      nodeStack.push(leaf);
      stateStack.push(chosen.state);
      cursor++;
      steps.push({
        step: stepNum,
        stack: stackView,
        remainingInput: inputView,
        action: "SHIFT",
        detail: `Shift '${lookahead}' and go to state I${chosen.state}.`,
      });
      continue;
    }

    // Reduce
    const prod = aug.productions[chosen.productionId];
    const popCount = prod.rhs.length;
    const children: ParseTreeNode[] = [];

    if (popCount === 0) {
      children.push({
        id: `n${++nodeCounter}`,
        symbol: EPSILON,
        kind: "epsilon",
        children: [],
      });
    } else {
      for (let k = 0; k < popCount; k++) {
        stateStack.pop();
        children.unshift(nodeStack.pop()!);
      }
    }

    const parentState = stateStack[stateStack.length - 1];
    const nextState = table.goto.get(parentState)?.get(prod.lhs);
    if (nextState === undefined) {
      const msg = `Internal error: missing GOTO[I${parentState}, ${prod.lhs}].`;
      steps.push({
        step: stepNum,
        stack: stackView,
        remainingInput: inputView,
        action: "ERROR",
        detail: msg,
        error: true,
      });
      return {
        engine: "SLR(1)",
        accepted: false,
        inputTokens: tokens,
        steps,
        error: msg,
      };
    }

    const newNode: ParseTreeNode = {
      id: `n${++nodeCounter}`,
      symbol: prod.lhs,
      kind: "nonterminal",
      children,
      productionId: prod.id - 1, // map back to original grammar index
    };
    nodeStack.push(newNode);
    stateStack.push(nextState);

    const rhsText = prod.rhs.length === 0 ? EPSILON : prod.rhs.join(" ");
    steps.push({
      step: stepNum,
      stack: stackView,
      remainingInput: inputView,
      action: "REDUCE",
      detail: `Reduce by ${prod.lhs} -> ${rhsText}; GOTO state I${nextState}.`,
      productionId: prod.id - 1,
    });
  }

  return {
    engine: "SLR(1)",
    accepted: false,
    inputTokens: tokens,
    steps,
    error: "Exceeded maximum parser steps.",
  };
}
