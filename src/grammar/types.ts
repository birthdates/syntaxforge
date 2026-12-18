/**
 * Core data structures for SyntaxForge grammar representation,
 * analysis results, parsing engines, and visualizers.
 */

export const EPSILON = "ε";
export const EOF_SYMBOL = "$";
export const AUGMENTED_SUFFIX = "'";

export type SymbolKind = "terminal" | "nonterminal" | "epsilon" | "eof";

export interface SourceLocation {
  line: number;
  column: number;
}

export interface Production {
  /** Zero-based unique production index within the grammar. */
  id: number;
  /** Left-hand side nonterminal name. */
  lhs: string;
  /** Right-hand side symbols. Empty array represents epsilon (ε). */
  rhs: string[];
  /** Optional source location in the grammar input. */
  loc?: SourceLocation;
  /** Whether this production was synthesized by EBNF desugaring or grammar augmentation. */
  synthetic?: boolean;
}

export interface Grammar {
  name: string;
  startSymbol: string;
  nonterminals: string[];
  terminals: string[];
  productions: Production[];
  /** Explicit token declarations from `%token` directives. */
  declaredTokens: string[];
  /** Original source text if parsed from string. */
  source?: string;
}

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  symbol?: string;
  productionId?: number;
  loc?: SourceLocation;
  suggestion?: string;
}

export interface GrammarValidationResult {
  valid: boolean;
  diagnostics: Diagnostic[];
  unreachableNonterminals: string[];
  unproductiveNonterminals: string[];
  leftRecursiveNonterminals: string[];
  directLeftRecursive: string[];
  indirectLeftRecursive: string[];
  unitCycles: string[][];
  hasEpsilonProductions: boolean;
}

export interface SetWitness {
  terminal: string;
  reason: string;
  productionId?: number;
}

export interface GrammarSets {
  nullable: Set<string>;
  first: Map<string, Set<string>>;
  follow: Map<string, Set<string>>;
  firstWitnesses: Map<string, SetWitness[]>;
  followWitnesses: Map<string, SetWitness[]>;
}

export interface ParseTreeNode {
  id: string;
  symbol: string;
  kind: SymbolKind;
  value?: string;
  children: ParseTreeNode[];
  productionId?: number;
}

export interface Token {
  type: string;
  lexeme: string;
  position: number;
}

export interface ParseTraceStep {
  step: number;
  stack: string[];
  remainingInput: string[];
  action: string;
  detail: string;
  productionId?: number;
  error?: boolean;
}

export interface ParseResult {
  engine: "LL(1)" | "SLR(1)" | "Earley";
  accepted: boolean;
  inputTokens: Token[];
  steps: ParseTraceStep[];
  tree?: ParseTreeNode;
  error?: string;
  /** For Earley: whether more than one distinct parse tree exists. */
  ambiguous?: boolean;
  parseCount?: number;
  alternateTrees?: ParseTreeNode[];
}

export interface LL1Conflict {
  nonterminal: string;
  terminal: string;
  productionIds: number[];
  kind: "FIRST/FIRST" | "FIRST/FOLLOW";
  counterexample?: string[];
}

export interface LL1Table {
  startSymbol: string;
  nonterminals: string[];
  terminals: string[];
  /** table.get(nonterminal)?.get(terminal) => array of production IDs */
  entries: Map<string, Map<string, number[]>>;
  conflicts: LL1Conflict[];
  isLL1: boolean;
}

export interface LRItem {
  productionId: number;
  dot: number;
}

export interface LRState {
  id: number;
  items: LRItem[];
  transitions: Map<string, number>;
}

export interface LRAutomaton {
  augmentedGrammar: Grammar;
  states: LRState[];
  symbols: string[];
}

export type LRAction =
  | { type: "shift"; state: number }
  | { type: "reduce"; productionId: number }
  | { type: "accept" };

export interface LRConflict {
  stateId: number;
  terminal: string;
  actions: LRAction[];
  kind: "shift/reduce" | "reduce/reduce";
  counterexample?: string[];
}

export interface SLR1Table {
  automaton: LRAutomaton;
  terminals: string[];
  nonterminals: string[];
  /** action.get(stateId)?.get(terminal) => LRAction[] */
  action: Map<number, Map<string, LRAction[]>>;
  /** goto.get(stateId)?.get(nonterminal) => target stateId */
  goto: Map<number, Map<string, number>>;
  conflicts: LRConflict[];
  isSLR1: boolean;
}

export interface EarleyItem {
  productionId: number;
  dot: number;
  origin: number;
  completedChildren?: ParseTreeNode[];
}

export interface EarleyChartResult {
  accepted: boolean;
  ambiguous: boolean;
  parseCount: number;
  sets: EarleyItem[][];
  tree?: ParseTreeNode;
  alternateTrees: ParseTreeNode[];
  error?: string;
}

export interface GrammarTransformResult {
  grammar: Grammar;
  changed: boolean;
  log: string[];
}
