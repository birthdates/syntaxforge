export interface GrammarPreset {
  id: string;
  label: string;
  description: string;
  source: string;
  sampleInput: string;
}

export const GRAMMAR_PRESETS: GrammarPreset[] = [
  {
    id: "expr-ll1",
    label: "Arithmetic Expressions (LL(1))",
    description: "Classic right-factored arithmetic expression grammar. Conflict-free in LL(1), SLR(1), and Earley.",
    source: `%name ArithmeticExprLL1
%start Expr

Expr     -> Term ExprTail
ExprTail -> "+" Term ExprTail
          | "-" Term ExprTail
          | ε

Term     -> Factor TermTail
TermTail -> "*" Factor TermTail
          | "/" Factor TermTail
          | ε

Factor   -> "(" Expr ")"
          | id
          | num
`,
    sampleInput: "id + num * ( id - num )",
  },
  {
    id: "expr-lr",
    label: "Arithmetic Expressions (LR / Left-Recursive)",
    description: "Natural left-recursive expression grammar. Not LL(1), but cleanly SLR(1) and unambiguous.",
    source: `%name ArithmeticExprLR
%start Expr

Expr   -> Expr "+" Term
        | Expr "-" Term
        | Term

Term   -> Term "*" Factor
        | Term "/" Factor
        | Factor

Factor -> "(" Expr ")"
        | id
        | num
`,
    sampleInput: "id + num * id",
  },
  {
    id: "json",
    label: "JSON Subset",
    description: "Recursive object and array grammar modeling core JSON syntax.",
    source: `%name JsonSubset
%start Value

Value   -> Object
         | Array
         | string
         | number
         | "true"
         | "false"
         | "null"

Object  -> "{" Members "}"
Members -> Pair MorePairs | ε
MorePairs -> "," Pair MorePairs | ε
Pair    -> string ":" Value

Array    -> "[" Elements "]"
Elements -> Value MoreValues | ε
MoreValues -> "," Value MoreValues | ε
`,
    sampleInput: `{ string : [ number , "true" , "null" ] }`,
  },
  {
    id: "sql",
    label: "SQL SELECT Subset",
    description: "A practical query-language subset with SELECT lists, FROM tables, WHERE predicates, and ORDER BY.",
    source: `%name SqlSelect
%start Query

Query      -> "SELECT" SelectList "FROM" ident WhereOpt OrderOpt
SelectList -> "*"
            | ColList
ColList    -> ident ColTail
ColTail    -> "," ident ColTail | ε

WhereOpt   -> "WHERE" Cond | ε
Cond       -> ident Op Literal CondTail
CondTail   -> "AND" Cond | "OR" Cond | ε
Op         -> "=" | "!=" | "<" | ">"
Literal    -> num | string | ident

OrderOpt   -> "ORDER" "BY" ident DirOpt | ε
DirOpt     -> "ASC" | "DESC" | ε
`,
    sampleInput: `"SELECT" ident , ident "FROM" ident "WHERE" ident "=" num "ORDER" "BY" ident "DESC"`,
  },
  {
    id: "bool",
    label: "Boolean Logic",
    description: "Propositional logic with precedence: OR < AND < NOT < parens/atom.",
    source: `%name BooleanLogic
%start OrExpr

OrExpr   -> OrExpr "OR" AndExpr
          | AndExpr
AndExpr  -> AndExpr "AND" NotExpr
          | NotExpr
NotExpr  -> "NOT" NotExpr
          | Primary
Primary  -> "(" OrExpr ")"
          | "true"
          | "false"
          | id
`,
    sampleInput: `"NOT" id "AND" ( "true" "OR" id )`,
  },
  {
    id: "dangling-else",
    label: "Dangling Else (Ambiguous)",
    description: "The famous ambiguous if-then-else grammar. Produces a shift/reduce conflict in SLR(1) and ambiguity in Earley.",
    source: `%name DanglingElse
%start Stmt

Stmt -> "if" cond "then" Stmt
      | "if" cond "then" Stmt "else" Stmt
      | other
`,
    sampleInput: `"if" cond "then" "if" cond "then" other "else" other`,
  },
];

export function getPresetById(id: string): GrammarPreset | undefined {
  return GRAMMAR_PRESETS.find((p) => p.id === id);
}
