import { EPSILON, type Grammar, type Production, type SourceLocation } from "./types.js";

/**
 * Error thrown when a grammar specification contains syntax errors.
 */
export class GrammarSyntaxError extends Error {
  public readonly loc: SourceLocation;

  constructor(message: string, loc: SourceLocation) {
    super(`Grammar syntax error at line ${loc.line}, column ${loc.column}: ${message}`);
    this.name = "GrammarSyntaxError";
    this.loc = loc;
  }
}

type GTokenKind =
  | "IDENT"
  | "STRING"
  | "DIRECTIVE"
  | "ARROW"
  | "PIPE"
  | "SEMI"
  | "LPAREN"
  | "RPAREN"
  | "STAR"
  | "PLUS"
  | "QUEST"
  | "EOF";

interface GToken {
  kind: GTokenKind;
  value: string;
  loc: SourceLocation;
}

function tokenizeGrammar(input: string): GToken[] {
  const tokens: GToken[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1): void => {
    for (let k = 0; k < count; k++) {
      if (input[i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < input.length) {
    const ch = input[i];

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance();
      continue;
    }

    // Line comments: // or #
    if ((ch === "/" && input[i + 1] === "/") || ch === "#") {
      while (i < input.length && input[i] !== "\n") {
        advance();
      }
      continue;
    }

    // Block comments: /* ... */
    if (ch === "/" && input[i + 1] === "*") {
      const startLoc = { line, column: col };
      advance(2);
      let closed = false;
      while (i < input.length) {
        if (input[i] === "*" && input[i + 1] === "/") {
          advance(2);
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        throw new GrammarSyntaxError("Unterminated block comment", startLoc);
      }
      continue;
    }

    const loc: SourceLocation = { line, column: col };

    // Directives: %start, %token, %name
    if (ch === "%") {
      advance();
      let name = "";
      while (i < input.length && /[A-Za-z0-9_-]/.test(input[i])) {
        name += input[i];
        advance();
      }
      if (!name) {
        throw new GrammarSyntaxError("Expected directive name after '%'", loc);
      }
      tokens.push({ kind: "DIRECTIVE", value: name.toLowerCase(), loc });
      continue;
    }

    // Quoted terminal strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      advance();
      let str = "";
      let closed = false;
      while (i < input.length) {
        const cur = input[i];
        if (cur === "\\") {
          advance();
          if (i >= input.length) break;
          const esc = input[i];
          if (esc === "n") str += "\n";
          else if (esc === "t") str += "\t";
          else if (esc === "r") str += "\r";
          else str += esc;
          advance();
          continue;
        }
        if (cur === quote) {
          advance();
          closed = true;
          break;
        }
        if (cur === "\n") {
          throw new GrammarSyntaxError("Unterminated string literal", loc);
        }
        str += cur;
        advance();
      }
      if (!closed) {
        throw new GrammarSyntaxError("Unterminated string literal", loc);
      }
      tokens.push({ kind: "STRING", value: str, loc });
      continue;
    }

    // Arrows: ->, ::=, =
    if (ch === "-" && input[i + 1] === ">") {
      advance(2);
      tokens.push({ kind: "ARROW", value: "->", loc });
      continue;
    }
    if (ch === ":" && input[i + 1] === ":" && input[i + 2] === "=") {
      advance(3);
      tokens.push({ kind: "ARROW", value: "::=", loc });
      continue;
    }
    if (ch === "=") {
      advance();
      tokens.push({ kind: "ARROW", value: "=", loc });
      continue;
    }

    // Punctuation
    if (ch === "|") {
      advance();
      tokens.push({ kind: "PIPE", value: "|", loc });
      continue;
    }
    if (ch === ";") {
      advance();
      tokens.push({ kind: "SEMI", value: ";", loc });
      continue;
    }
    if (ch === "(") {
      advance();
      tokens.push({ kind: "LPAREN", value: "(", loc });
      continue;
    }
    if (ch === ")") {
      advance();
      tokens.push({ kind: "RPAREN", value: ")", loc });
      continue;
    }
    if (ch === "*") {
      advance();
      tokens.push({ kind: "STAR", value: "*", loc });
      continue;
    }
    if (ch === "+") {
      advance();
      tokens.push({ kind: "PLUS", value: "+", loc });
      continue;
    }
    if (ch === "?") {
      advance();
      tokens.push({ kind: "QUEST", value: "?", loc });
      continue;
    }

    // Epsilon Unicode symbol
    if (ch === EPSILON) {
      advance();
      tokens.push({ kind: "IDENT", value: EPSILON, loc });
      continue;
    }

    // Identifiers (nonterminals, unquoted terminals, ε keywords)
    if (/[A-Za-z_]/.test(ch)) {
      let ident = "";
      while (i < input.length && /[A-Za-z0-9_']/.test(input[i])) {
        ident += input[i];
        advance();
      }
      tokens.push({ kind: "IDENT", value: ident, loc });
      continue;
    }

    throw new GrammarSyntaxError(`Unexpected character '${ch}'`, loc);
  }

  tokens.push({ kind: "EOF", value: "", loc: { line, column: col } });
  return tokens;
}

const EPSILON_WORDS = new Set([EPSILON, "epsilon", "empty", "eps"]);

function isEpsilonToken(tok: GToken): boolean {
  return tok.kind === "IDENT" && EPSILON_WORDS.has(tok.value);
}

function formatSymbol(sym: string): string {
  if (sym === EPSILON || /^[A-Za-z_][A-Za-z0-9_']*$/.test(sym)) {
    return sym;
  }
  return JSON.stringify(sym);
}

/**
 * Formats a production back into clean readable BNF syntax.
 */
export function formatProduction(p: Production): string {
  const rhsStr = p.rhs.length === 0 ? EPSILON : p.rhs.map(formatSymbol).join(" ");
  return `${p.lhs} -> ${rhsStr}`;
}

/**
 * Formats an entire grammar into canonical BNF text.
 */
export function formatGrammar(grammar: Grammar): string {
  const lines: string[] = [];
  if (grammar.name && grammar.name !== "Untitled") {
    lines.push(`%name ${grammar.name}`);
  }
  lines.push(`%start ${grammar.startSymbol}`);
  if (grammar.declaredTokens.length > 0) {
    lines.push(`%token ${grammar.declaredTokens.map(formatSymbol).join(" ")}`);
  }
  lines.push("");

  const grouped = new Map<string, string[]>();
  for (const nt of grammar.nonterminals) {
    grouped.set(nt, []);
  }
  for (const p of grammar.productions) {
    if (!grouped.has(p.lhs)) grouped.set(p.lhs, []);
    grouped.get(p.lhs)!.push(p.rhs.length === 0 ? EPSILON : p.rhs.map(formatSymbol).join(" "));
  }

  for (const [lhs, alts] of grouped) {
    if (alts.length === 0) continue;
    if (alts.length === 1) {
      lines.push(`${lhs} -> ${alts[0]}`);
    } else {
      lines.push(`${lhs} -> ${alts[0]}`);
      for (let i = 1; i < alts.length; i++) {
        lines.push(`${" ".repeat(lhs.length)}  | ${alts[i]}`);
      }
    }
  }
  return lines.join("\n") + "\n";
}

/**
 * Re-indexes production IDs and recomputes terminal/nonterminal sets cleanly.
 */
export function rebuildGrammar(
  name: string,
  startSymbol: string,
  rawProductions: Array<{ lhs: string; rhs: string[]; loc?: SourceLocation; synthetic?: boolean }>,
  declaredTokens: string[] = [],
  source?: string,
): Grammar {
  const ntOrder: string[] = [];
  const ntSet = new Set<string>();

  if (startSymbol) {
    ntSet.add(startSymbol);
    ntOrder.push(startSymbol);
  }
  for (const p of rawProductions) {
    if (!ntSet.has(p.lhs)) {
      ntSet.add(p.lhs);
      ntOrder.push(p.lhs);
    }
  }

  const termOrder: string[] = [];
  const termSet = new Set<string>();
  for (const t of declaredTokens) {
    if (!ntSet.has(t) && !termSet.has(t)) {
      termSet.add(t);
      termOrder.push(t);
    }
  }

  const productions: Production[] = rawProductions.map((p, idx) => {
    const cleanedRhs = p.rhs.filter((s) => s !== EPSILON && s !== "");
    for (const sym of cleanedRhs) {
      if (!ntSet.has(sym) && !termSet.has(sym)) {
        termSet.add(sym);
        termOrder.push(sym);
      }
    }
    return {
      id: idx,
      lhs: p.lhs,
      rhs: cleanedRhs,
      loc: p.loc,
      synthetic: p.synthetic,
    };
  });

  return {
    name,
    startSymbol,
    nonterminals: ntOrder,
    terminals: termOrder,
    productions,
    declaredTokens: [...declaredTokens],
    source,
  };
}

/**
 * Parses a BNF/EBNF grammar specification into a normalized Grammar object.
 * Supports:
 *   - Directives: `%name`, `%start`, `%token`
 *   - Rule arrows: `->`, `::=`, `=`
 *   - Alternation: `|`
 *   - Epsilon: `ε`, `epsilon`, `empty`, `eps`
 *   - EBNF operators: `( ... )`, `?`, `*`, `+` (automatically desugared)
 *   - Comments: `//`, `#`, `/* ... *\/`
 */
export function parseGrammar(source: string, fallbackName = "Untitled"): Grammar {
  const tokens = tokenizeGrammar(source);
  let pos = 0;

  const peek = (offset = 0): GToken => tokens[Math.min(pos + offset, tokens.length - 1)];
  const next = (): GToken => tokens[Math.min(pos++, tokens.length - 1)];

  let name = fallbackName;
  let explicitStart: string | undefined;
  const declaredTokens: string[] = [];

  const rawProductions: Array<{
    lhs: string;
    rhs: string[];
    loc?: SourceLocation;
    synthetic?: boolean;
  }> = [];

  let synthCounter = 0;
  const freshHelper = (base: string): string => {
    synthCounter++;
    return `${base}_ebnf${synthCounter}`;
  };

  // Detect whether the upcoming tokens start a new rule (IDENT followed by ARROW)
  const isRuleStart = (): boolean => {
    return peek(0).kind === "IDENT" && peek(1).kind === "ARROW";
  };

  const parsePrimary = (ownerLhs: string): string => {
    const tok = peek();
    if (tok.kind === "LPAREN") {
      next();
      const alts = parseAlternatives(ownerLhs, true);
      if (peek().kind !== "RPAREN") {
        throw new GrammarSyntaxError("Expected ')' to close group", peek().loc);
      }
      next();
      // If single single-symbol alt, return it directly
      if (alts.length === 1 && alts[0].length === 1) {
        return alts[0][0];
      }
      const helper = freshHelper(ownerLhs);
      for (const alt of alts) {
        rawProductions.push({ lhs: helper, rhs: alt, loc: tok.loc, synthetic: true });
      }
      return helper;
    }

    if (tok.kind === "STRING") {
      next();
      if (tok.value.length === 0) {
        return EPSILON;
      }
      return tok.value;
    }

    if (tok.kind === "IDENT") {
      next();
      if (isEpsilonToken(tok)) {
        return EPSILON;
      }
      return tok.value;
    }

    throw new GrammarSyntaxError(`Expected symbol or '(', found '${tok.value || tok.kind}'`, tok.loc);
  };

  const parseAtom = (ownerLhs: string): string => {
    const base = parsePrimary(ownerLhs);
    const mod = peek();

    if (mod.kind === "QUEST") {
      next();
      const helper = freshHelper(ownerLhs);
      rawProductions.push({ lhs: helper, rhs: base === EPSILON ? [] : [base], loc: mod.loc, synthetic: true });
      rawProductions.push({ lhs: helper, rhs: [], loc: mod.loc, synthetic: true });
      return helper;
    }

    if (mod.kind === "STAR") {
      next();
      const helper = freshHelper(ownerLhs);
      if (base !== EPSILON) {
        rawProductions.push({ lhs: helper, rhs: [base, helper], loc: mod.loc, synthetic: true });
      }
      rawProductions.push({ lhs: helper, rhs: [], loc: mod.loc, synthetic: true });
      return helper;
    }

    if (mod.kind === "PLUS") {
      next();
      const helper = freshHelper(ownerLhs);
      const item = base === EPSILON ? [] : [base];
      rawProductions.push({ lhs: helper, rhs: [...item, helper], loc: mod.loc, synthetic: true });
      rawProductions.push({ lhs: helper, rhs: [...item], loc: mod.loc, synthetic: true });
      return helper;
    }

    return base;
  };

  const parseSequence = (ownerLhs: string, insideGroup: boolean): string[] => {
    const seq: string[] = [];
    while (true) {
      const tok = peek();
      if (
        tok.kind === "EOF" ||
        tok.kind === "PIPE" ||
        tok.kind === "SEMI" ||
        tok.kind === "DIRECTIVE"
      ) {
        break;
      }
      if (insideGroup && tok.kind === "RPAREN") {
        break;
      }
      if (!insideGroup && isRuleStart()) {
        break;
      }
      if (tok.kind === "RPAREN" && !insideGroup) {
        throw new GrammarSyntaxError("Unmatched ')'", tok.loc);
      }
      const sym = parseAtom(ownerLhs);
      if (sym !== EPSILON) {
        seq.push(sym);
      }
    }
    return seq;
  };

  const parseAlternatives = (ownerLhs: string, insideGroup: boolean): string[][] => {
    const alts: string[][] = [];
    alts.push(parseSequence(ownerLhs, insideGroup));
    while (peek().kind === "PIPE") {
      next();
      alts.push(parseSequence(ownerLhs, insideGroup));
    }
    return alts;
  };

  while (peek().kind !== "EOF") {
    const tok = peek();

    if (tok.kind === "SEMI") {
      next();
      continue;
    }

    if (tok.kind === "DIRECTIVE") {
      next();
      if (tok.value === "start") {
        const startTok = next();
        if (startTok.kind !== "IDENT") {
          throw new GrammarSyntaxError("Expected nonterminal name after %start", startTok.loc);
        }
        explicitStart = startTok.value;
      } else if (tok.value === "name") {
        const nameTok = next();
        if (nameTok.kind !== "IDENT" && nameTok.kind !== "STRING") {
          throw new GrammarSyntaxError("Expected grammar name after %name", nameTok.loc);
        }
        name = nameTok.value;
      } else if (tok.value === "token") {
        while (
          peek().kind === "IDENT" ||
          peek().kind === "STRING"
        ) {
          if (isRuleStart()) break;
          declaredTokens.push(next().value);
        }
      } else {
        throw new GrammarSyntaxError(`Unknown directive '%${tok.value}'`, tok.loc);
      }
      if (peek().kind === "SEMI") next();
      continue;
    }

    if (tok.kind === "IDENT" && peek(1).kind === "ARROW") {
      const lhsTok = next();
      next(); // consume ARROW
      const alts = parseAlternatives(lhsTok.value, false);
      for (const alt of alts) {
        rawProductions.push({ lhs: lhsTok.value, rhs: alt, loc: lhsTok.loc });
      }
      if (peek().kind === "SEMI") next();
      continue;
    }

    throw new GrammarSyntaxError(
      `Expected rule definition or directive, found '${tok.value || tok.kind}'`,
      tok.loc,
    );
  }

  if (rawProductions.length === 0) {
    throw new GrammarSyntaxError("Grammar contains no productions", { line: 1, column: 1 });
  }

  const startSymbol = explicitStart ?? rawProductions[0].lhs;
  return rebuildGrammar(name, startSymbol, rawProductions, declaredTokens, source);
}
