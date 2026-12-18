import { computeShortestDerivations, tokenizeInput } from "../analysis/diagnostics.js";
import { computeGrammarSets, firstOfSequence } from "../analysis/sets.js";
import {
  EOF_SYMBOL,
  EPSILON,
  type Grammar,
  type GrammarSets,
  type LL1Conflict,
  type LL1Table,
  type ParseResult,
  type ParseTraceStep,
  type ParseTreeNode,
} from "../grammar/types.js";

/**
 * Builds the LL(1) predictive parsing table for a grammar,
 * detecting all FIRST/FIRST and FIRST/FOLLOW conflicts.
 */
export function buildLL1Table(grammar: Grammar, precomputedSets?: GrammarSets): LL1Table {
  const sets = precomputedSets ?? computeGrammarSets(grammar);
  const terminals = [...grammar.terminals, EOF_SYMBOL];
  const entries = new Map<string, Map<string, number[]>>();

  for (const nt of grammar.nonterminals) {
    entries.set(nt, new Map());
  }

  const addEntry = (nt: string, term: string, prodId: number): void => {
    const row = entries.get(nt)!;
    if (!row.has(term)) row.set(term, []);
    const list = row.get(term)!;
    if (!list.includes(prodId)) list.push(prodId);
  };

  for (const p of grammar.productions) {
    const rhsFirst = firstOfSequence(p.rhs, sets);
    for (const t of rhsFirst) {
      if (t !== EPSILON) {
        addEntry(p.lhs, t, p.id);
      }
    }
    if (rhsFirst.has(EPSILON)) {
      for (const f of sets.follow.get(p.lhs) ?? []) {
        addEntry(p.lhs, f, p.id);
      }
    }
  }

  const shortest = computeShortestDerivations(grammar);
  const conflicts: LL1Conflict[] = [];
  for (const [nt, row] of entries) {
    for (const [term, prodIds] of row) {
      if (prodIds.length > 1) {
        const hasNullable = prodIds.some((id) => {
          const p = grammar.productions[id];
          return firstOfSequence(p.rhs, sets).has(EPSILON);
        });
        const witness = term === EOF_SYMBOL ? shortest.get(nt) ?? [] : [term];
        conflicts.push({
          nonterminal: nt,
          terminal: term,
          productionIds: prodIds,
          kind: hasNullable ? "FIRST/FOLLOW" : "FIRST/FIRST",
          counterexample: witness,
        });
      }
    }
  }

  return {
    startSymbol: grammar.startSymbol,
    nonterminals: [...grammar.nonterminals],
    terminals,
    entries,
    conflicts,
    isLL1: conflicts.length === 0,
  };
}

/**
 * Parses an input string using the LL(1) predictive parser, producing
 * a full step-by-step stack trace and concrete syntax tree (CST).
 */
export function parseLL1(
  grammar: Grammar,
  input: string,
  precomputedTable?: LL1Table,
): ParseResult {
  const table = precomputedTable ?? buildLL1Table(grammar);
  const tokens = tokenizeInput(input, grammar);
  const ntSet = new Set(grammar.nonterminals);
  const steps: ParseTraceStep[] = [];

  if (!table.isLL1) {
    return {
      engine: "LL(1)",
      accepted: false,
      inputTokens: tokens,
      steps: [
        {
          step: 0,
          stack: [EOF_SYMBOL, grammar.startSymbol],
          remainingInput: [...tokens.map((t) => t.type), EOF_SYMBOL],
          action: "ERROR",
          detail: `Grammar is not LL(1) (${table.conflicts.length} conflict${table.conflicts.length === 1 ? "" : "s"}). Resolve conflicts or use SLR(1)/Earley.`,
          error: true,
        },
      ],
      error: `Grammar has ${table.conflicts.length} LL(1) table conflict(s).`,
    };
  }

  let nodeCounter = 0;
  const makeNode = (symbol: string, kind: ParseTreeNode["kind"], productionId?: number): ParseTreeNode => ({
    id: `n${++nodeCounter}`,
    symbol,
    kind,
    children: [],
    productionId,
  });

  const root = makeNode(grammar.startSymbol, "nonterminal");
  const symbolStack: Array<{ sym: string; node?: ParseTreeNode }> = [
    { sym: EOF_SYMBOL },
    { sym: grammar.startSymbol, node: root },
  ];

  const inputQueue = [...tokens.map((t) => t.type), EOF_SYMBOL];
  let cursor = 0;
  let stepNum = 0;
  const maxSteps = Math.max(500, tokens.length * 50 + 100);

  while (symbolStack.length > 0 && stepNum < maxSteps) {
    stepNum++;
    const top = symbolStack[symbolStack.length - 1];
    const lookahead = inputQueue[cursor];
    const stackView = symbolStack.map((s) => s.sym);
    const inputView = inputQueue.slice(cursor);

    if (top.sym === EOF_SYMBOL && lookahead === EOF_SYMBOL) {
      steps.push({
        step: stepNum,
        stack: stackView,
        remainingInput: inputView,
        action: "ACCEPT",
        detail: "Stack and input reached end-of-file ($).",
      });
      return {
        engine: "LL(1)",
        accepted: true,
        inputTokens: tokens,
        steps,
        tree: root,
      };
    }

    if (!ntSet.has(top.sym)) {
      if (top.sym === lookahead) {
        symbolStack.pop();
        if (top.node) {
          top.node.value = tokens[cursor]?.lexeme ?? lookahead;
        }
        cursor++;
        steps.push({
          step: stepNum,
          stack: stackView,
          remainingInput: inputView,
          action: "MATCH",
          detail: `Matched terminal '${lookahead}'.`,
        });
        continue;
      }

      const msg = `Expected '${top.sym}' but found '${lookahead}' at token index ${cursor}.`;
      steps.push({
        step: stepNum,
        stack: stackView,
        remainingInput: inputView,
        action: "ERROR",
        detail: msg,
        error: true,
      });
      return {
        engine: "LL(1)",
        accepted: false,
        inputTokens: tokens,
        steps,
        error: msg,
      };
    }

    // Nonterminal expansion
    const prodIds = table.entries.get(top.sym)?.get(lookahead);
    if (!prodIds || prodIds.length === 0) {
      const expected = [...(table.entries.get(top.sym)?.keys() ?? [])];
      const msg = `No LL(1) rule for M[${top.sym}, ${lookahead}]. Expected one of: ${expected.join(", ") || "∅"}.`;
      steps.push({
        step: stepNum,
        stack: stackView,
        remainingInput: inputView,
        action: "ERROR",
        detail: msg,
        error: true,
      });
      return {
        engine: "LL(1)",
        accepted: false,
        inputTokens: tokens,
        steps,
        error: msg,
      };
    }

    const prod = grammar.productions[prodIds[0]];
    symbolStack.pop();

    const childNodes: ParseTreeNode[] = [];
    if (prod.rhs.length === 0) {
      const epsNode = makeNode(EPSILON, "epsilon");
      childNodes.push(epsNode);
    } else {
      for (const sym of prod.rhs) {
        childNodes.push(makeNode(sym, ntSet.has(sym) ? "nonterminal" : "terminal"));
      }
      for (let i = prod.rhs.length - 1; i >= 0; i--) {
        symbolStack.push({ sym: prod.rhs[i], node: childNodes[i] });
      }
    }

    if (top.node) {
      top.node.productionId = prod.id;
      top.node.children = childNodes;
    }

    const rhsText = prod.rhs.length === 0 ? EPSILON : prod.rhs.join(" ");
    steps.push({
      step: stepNum,
      stack: stackView,
      remainingInput: inputView,
      action: "EXPAND",
      detail: `Apply (${prod.id}) ${prod.lhs} -> ${rhsText}`,
      productionId: prod.id,
    });
  }

  return {
    engine: "LL(1)",
    accepted: false,
    inputTokens: tokens,
    steps,
    error: "Exceeded maximum parser steps.",
  };
}
