# SyntaxForge Grammar Specification (`.sf`)

SyntaxForge accepts clean BNF and EBNF grammar files.

## Directives

- `%name <Name>` — Sets the display name of the grammar.
- `%start <Nonterminal>` — Overrides the default start symbol (defaults to the LHS of the first production).
- `%token <t1> <t2> ...` — Optionally declares explicit terminal symbols.

## Comments

- Single-line comments: `// comment` or `# comment`
- Block comments: `/* multi-line comment */`

## Rules

Rules support `->`, `::=`, or `=` as the separator, and `|` for alternation. Trailing semicolons `;` are optional.

```bnf
%name SimpleExpr
%start Expr

Expr -> Expr "+" Term | Term
Term -> num | "(" Expr ")"
```

## Epsilon (Empty Production)

Any of the following represents an empty production:

- `ε`
- `epsilon`
- `empty`
- `eps`

## EBNF Operators

SyntaxForge automatically desugars EBNF operators into clean helper nonterminals:

| Operator | Meaning |
| --- | --- |
| `( A \| B )` | Grouping / sub-alternation |
| `X?` | Optional (zero or one) |
| `X*` | Zero or more |
| `X+` | One or more |

## Terminals vs. Nonterminals

- Any symbol that appears on the left-hand side (`LHS`) of at least one rule is a **nonterminal**.
- Quoted strings (e.g., `"+"`, `'if'`, `"SELECT"`) and any identifier that never appears on an LHS are **terminals**.
