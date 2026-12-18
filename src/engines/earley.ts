import { tokenizeInput } from "../analysis/diagnostics.js";
import { computeGrammarSets } from "../analysis/sets.js";
import {
  EPSILON,
  type EarleyChartResult,
  type EarleyItem,
  type Grammar,
  type ParseResult,
  type ParseTraceStep,
  type ParseTreeNode,
} from "../grammar/types.js";

interface InternalItem {
  id: number;
  productionId: number;
  dot: number;
  origin: number;
  /** Backpointers: list of ways this item's RHS was matched up to `dot`. */
  derivations: Array<{
    prevItemId?: number;
    child?: {
      kind: "terminal";
      symbol: string;
      value: string;
    } | {
      kind: "nonterminal";
      itemId: number;
    };
  }>;
}

/**
 * Full Earley parser supporting ALL context-free grammars including
 * left-recursive, right-recursive, nullable (Aycock–Horspool handling),
 * and ambiguous grammars. Detects ambiguity by extracting up to `maxTrees`
 * distinct parse trees from the completed chart!
 */
export function runEarleyChart(
  grammar: Grammar,
  input: string,
  maxTrees = 4,
): EarleyChartResult {
  const tokens = tokenizeInput(input, grammar);
  const ntSet = new Set(grammar.nonterminals);
  const sets = computeGrammarSets(grammar);
  const n = tokens.length;

  let nextId = 1;
  const chart: InternalItem[][] = Array.from({ length: n + 1 }, () => []);
  const itemMaps: Array<Map<string, InternalItem>> = Array.from({ length: n + 1 }, () => new Map());
  const byId = new Map<number, InternalItem>();

  const getOrAdd = (
    col: number,
    productionId: number,
    dot: number,
    origin: number,
  ): { item: InternalItem; created: boolean } => {
    const key = `${productionId}:${dot}:${origin}`;
    const existing = itemMaps[col].get(key);
    if (existing) {
      return { item: existing, created: false };
    }
    const item: InternalItem = {
      id: nextId++,
      productionId,
      dot,
      origin,
      derivations: [],
    };
    itemMaps[col].set(key, item);
    chart[col].push(item);
    byId.set(item.id, item);
    return { item, created: true };
  };

  // Helper to deduplicate backpointer additions
  const addDerivation = (
    target: InternalItem,
    prevItemId: number | undefined,
    child: InternalItem["derivations"][number]["child"],
  ): boolean => {
    const exists = target.derivations.some((d) => {
      if (d.prevItemId !== prevItemId) return false;
      if (!d.child && !child) return true;
      if (!d.child || !child) return false;
      if (d.child.kind !== child.kind) return false;
      if (d.child.kind === "terminal" && child.kind === "terminal") {
        return d.child.symbol === child.symbol && d.child.value === child.value;
      }
      if (d.child.kind === "nonterminal" && child.kind === "nonterminal") {
        return d.child.itemId === child.itemId;
      }
      return false;
    });
    if (exists) return false;
    target.derivations.push({ prevItemId, child });
    return true;
  };

  // Seed column 0 with all productions of the start symbol
  for (const p of grammar.productions) {
    if (p.lhs === grammar.startSymbol) {
      getOrAdd(0, p.id, 0, 0);
    }
  }

  for (let i = 0; i <= n; i++) {
    const predictedInCol = new Set<string>();
    const queue = chart[i];

    for (let idx = 0; idx < queue.length; idx++) {
      const item = queue[idx];
      const prod = grammar.productions[item.productionId];
      const nextSym = prod.rhs[item.dot];

      if (nextSym === undefined) {
        // COMPLETE
        for (const waiter of chart[item.origin]) {
          const wProd = grammar.productions[waiter.productionId];
          if (wProd.rhs[waiter.dot] === prod.lhs) {
            const { item: advanced } = getOrAdd(i, waiter.productionId, waiter.dot + 1, waiter.origin);
            addDerivation(advanced, waiter.id, { kind: "nonterminal", itemId: item.id });
          }
        }
        continue;
      }

      if (ntSet.has(nextSym)) {
        // PREDICT
        if (!predictedInCol.has(nextSym)) {
          predictedInCol.add(nextSym);
          for (const p of grammar.productions) {
            if (p.lhs === nextSym) {
              getOrAdd(i, p.id, 0, i);
            }
          }
        }
        // Aycock–Horspool nullable advancement shortcut
        if (sets.nullable.has(nextSym)) {
          const nullCompleted = chart[i].find(
            (c) =>
              c.origin === i &&
              grammar.productions[c.productionId].lhs === nextSym &&
              c.dot === grammar.productions[c.productionId].rhs.length,
          );
          if (nullCompleted) {
            const { item: advanced } = getOrAdd(i, item.productionId, item.dot + 1, item.origin);
            addDerivation(advanced, item.id, { kind: "nonterminal", itemId: nullCompleted.id });
          }
        }
      } else {
        // SCAN
        if (i < n && tokens[i].type === nextSym) {
          const { item: advanced } = getOrAdd(i + 1, item.productionId, item.dot + 1, item.origin);
          addDerivation(advanced, item.id, {
            kind: "terminal",
            symbol: tokens[i].type,
            value: tokens[i].lexeme,
          });
        }
      }
    }
  }

  // Locate completed start items in chart[n]
  const completedStarts = chart[n].filter((item) => {
    const prod = grammar.productions[item.productionId];
    return prod.lhs === grammar.startSymbol && item.origin === 0 && item.dot === prod.rhs.length;
  });

  const publicSets: EarleyItem[][] = chart.map((col) =>
    col.map((it) => ({ productionId: it.productionId, dot: it.dot, origin: it.origin })),
  );

  if (completedStarts.length === 0) {
    // Find furthest column with progress for better diagnostic message
    let furthest = 0;
    for (let i = n; i >= 0; i--) {
      if (chart[i].length > 0) {
        furthest = i;
        break;
      }
    }
    const found = furthest < n ? `'${tokens[furthest].type}'` : "end-of-input";
    return {
      accepted: false,
      ambiguous: false,
      parseCount: 0,
      sets: publicSets,
      alternateTrees: [],
      error: `Earley parse failed at token index ${furthest} (found ${found}).`,
    };
  }

  // Reconstruct up to maxTrees distinct parse trees
  let nodeCounter = 0;
  const buildTrees = (item: InternalItem, visiting: Set<number>): ParseTreeNode[] => {
    if (visiting.has(item.id)) return [];
    const prod = grammar.productions[item.productionId];

    const collectChains = (cur: InternalItem, depth: number): ParseTreeNode[][] => {
      if (cur.dot === 0 || depth > 200) {
        return [[]];
      }
      const chains: ParseTreeNode[][] = [];
      for (const deriv of cur.derivations) {
        if (chains.length >= maxTrees) break;
        const prev = deriv.prevItemId !== undefined ? byId.get(deriv.prevItemId) : undefined;
        const prefixes = prev ? collectChains(prev, depth + 1) : [[]];
        let childNodes: ParseTreeNode[] = [];
        if (deriv.child?.kind === "terminal") {
          childNodes = [
            {
              id: `e${++nodeCounter}`,
              symbol: deriv.child.symbol,
              kind: "terminal",
              value: deriv.child.value,
              children: [],
            },
          ];
        } else if (deriv.child?.kind === "nonterminal") {
          const subItem = byId.get(deriv.child.itemId);
          if (subItem) {
            const nextVisit = new Set(visiting);
            nextVisit.add(item.id);
            childNodes = buildTrees(subItem, nextVisit);
          }
        }
        for (const pref of prefixes) {
          for (const ch of childNodes) {
            if (chains.length >= maxTrees) break;
            chains.push([...pref, ch]);
          }
        }
      }
      return chains;
    };

    if (prod.rhs.length === 0) {
      return [
        {
          id: `e${++nodeCounter}`,
          symbol: prod.lhs,
          kind: "nonterminal",
          productionId: prod.id,
          children: [
            {
              id: `e${++nodeCounter}`,
              symbol: EPSILON,
              kind: "epsilon",
              children: [],
            },
          ],
        },
      ];
    }

    const chains = collectChains(item, 0);
    return chains.slice(0, maxTrees).map((children) => ({
      id: `e${++nodeCounter}`,
      symbol: prod.lhs,
      kind: "nonterminal",
      productionId: prod.id,
      children,
    }));
  };

  const allTrees: ParseTreeNode[] = [];
  for (const startItem of completedStarts) {
    if (allTrees.length >= maxTrees) break;
    const trees = buildTrees(startItem, new Set());
    for (const t of trees) {
      allTrees.push(t);
      if (allTrees.length >= maxTrees) break;
    }
  }

  return {
    accepted: true,
    ambiguous: allTrees.length > 1,
    parseCount: allTrees.length,
    sets: publicSets,
    tree: allTrees[0],
    alternateTrees: allTrees.slice(1),
  };
}

/**
 * Wraps Earley parsing into the uniform ParseResult interface with chart trace steps.
 */
export function parseEarley(grammar: Grammar, input: string, maxTrees = 4): ParseResult {
  const tokens = tokenizeInput(input, grammar);
  const chartResult = runEarleyChart(grammar, input, maxTrees);

  const steps: ParseTraceStep[] = chartResult.sets.map((col, idx) => ({
    step: idx + 1,
    stack: [`S(${idx}): ${col.length} items`],
    remainingInput: tokens.slice(idx).map((t) => t.type).concat("$"),
    action: idx === tokens.length ? (chartResult.accepted ? "ACCEPT" : "ERROR") : "CHART",
    detail: `Chart column S(${idx}) holds ${col.length} Earley item${col.length === 1 ? "" : "s"}.`,
    error: idx === tokens.length && !chartResult.accepted,
  }));

  return {
    engine: "Earley",
    accepted: chartResult.accepted,
    inputTokens: tokens,
    steps,
    tree: chartResult.tree,
    ambiguous: chartResult.ambiguous,
    parseCount: chartResult.parseCount,
    alternateTrees: chartResult.alternateTrees,
    error: chartResult.error,
  };
}
