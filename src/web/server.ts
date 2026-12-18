import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildLL1Table,
  buildSLR1Table,
  computeGrammarSets,
  eliminateLeftRecursion,
  exportAutomatonDot,
  formatGrammar,
  formatLRItem,
  generateTypeScriptLL1Parser,
  GRAMMAR_PRESETS,
  leftFactor,
  parseEarley,
  parseGrammar,
  parseLL1,
  parseSLR1,
  renderAutomatonSvg,
  renderParseTreeSvg,
  renderRailroadSvg,
  validateGrammar,
} from "../index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendFile(res: ServerResponse, fileName: string, contentType: string): void {
  const content = readFileSync(join(__dirname, fileName));
  res.writeHead(200, { "Content-Type": contentType });
  res.end(content);
}

function serializeAnalyze(source: string) {
  const grammar = parseGrammar(source);
  const validation = validateGrammar(grammar);
  const sets = computeGrammarSets(grammar);
  const ll1 = buildLL1Table(grammar, sets);
  const slr = buildSLR1Table(grammar);

  const conflictStateIds = new Set(slr.conflicts.map((c) => c.stateId));

  const ll1Matrix: Record<string, Record<string, number[]>> = {};
  for (const [nt, row] of ll1.entries) {
    ll1Matrix[nt] = {};
    for (const [term, ids] of row) {
      ll1Matrix[nt][term] = ids;
    }
  }

  const slrActions: Record<number, Record<string, string[]>> = {};
  for (const [stateId, row] of slr.action) {
    slrActions[stateId] = {};
    for (const [term, acts] of row) {
      slrActions[stateId][term] = acts.map((a) =>
        a.type === "shift" ? `s${a.state}` : a.type === "reduce" ? `r${a.productionId}` : "acc",
      );
    }
  }

  const slrGoto: Record<number, Record<string, number>> = {};
  for (const [stateId, row] of slr.goto) {
    slrGoto[stateId] = {};
    for (const [nt, target] of row) {
      slrGoto[stateId][nt] = target;
    }
  }

  const firstObj: Record<string, string[]> = {};
  const followObj: Record<string, string[]> = {};
  const firstWitnessObj: Record<string, unknown[]> = {};
  const followWitnessObj: Record<string, unknown[]> = {};
  for (const nt of grammar.nonterminals) {
    firstObj[nt] = [...(sets.first.get(nt) ?? [])];
    followObj[nt] = [...(sets.follow.get(nt) ?? [])];
    firstWitnessObj[nt] = sets.firstWitnesses.get(nt) ?? [];
    followWitnessObj[nt] = sets.followWitnesses.get(nt) ?? [];
  }

  return {
    grammar: {
      name: grammar.name,
      startSymbol: grammar.startSymbol,
      nonterminals: grammar.nonterminals,
      terminals: grammar.terminals,
      productions: grammar.productions,
    },
    validation,
    sets: {
      nullable: [...sets.nullable],
      first: firstObj,
      follow: followObj,
      firstWitnesses: firstWitnessObj,
      followWitnesses: followWitnessObj,
    },
    ll1: {
      isLL1: ll1.isLL1,
      terminals: ll1.terminals,
      nonterminals: ll1.nonterminals,
      entries: ll1Matrix,
      conflicts: ll1.conflicts,
    },
    slr1: {
      isSLR1: slr.isSLR1,
      stateCount: slr.automaton.states.length,
      terminals: slr.terminals,
      nonterminals: slr.nonterminals,
      actions: slrActions,
      goto: slrGoto,
      conflicts: slr.conflicts,
      states: slr.automaton.states.map((s) => ({
        id: s.id,
        items: s.items.map((it) => formatLRItem(it, slr.automaton.augmentedGrammar)),
        transitions: Object.fromEntries(s.transitions),
      })),
    },
    svgs: {
      railroad: renderRailroadSvg(grammar),
      automaton: renderAutomatonSvg(slr.automaton, conflictStateIds),
    },
  };
}

export function startStudioServer(port = 4173): void {
  const server = createServer(async (req, res) => {
    const url = (req.url ?? "/").split("?")[0];

    try {
      if (req.method === "GET" && url === "/") {
        sendFile(res, "index.html", "text/html; charset=utf-8");
        return;
      }
      if (req.method === "GET" && url === "/styles.css") {
        sendFile(res, "styles.css", "text/css; charset=utf-8");
        return;
      }
      if (req.method === "GET" && url === "/app.js") {
        sendFile(res, "app.js", "application/javascript; charset=utf-8");
        return;
      }
      if (req.method === "GET" && url === "/api/presets") {
        sendJson(res, 200, GRAMMAR_PRESETS);
        return;
      }

      if (req.method === "POST" && url === "/api/analyze") {
        const body = await readJsonBody(req);
        const source = String(body.source ?? "");
        sendJson(res, 200, serializeAnalyze(source));
        return;
      }

      if (req.method === "POST" && url === "/api/parse") {
        const body = await readJsonBody(req);
        const source = String(body.source ?? "");
        const input = String(body.input ?? "");
        const engine = String(body.engine ?? "earley").toLowerCase();
        const grammar = parseGrammar(source);

        const result =
          engine === "ll1"
            ? parseLL1(grammar, input)
            : engine === "slr1"
              ? parseSLR1(grammar, input, undefined, true)
              : parseEarley(grammar, input, 4);

        const treeSvg = result.tree
          ? renderParseTreeSvg(result.tree, `${result.engine} Parse Tree`)
          : undefined;
        const altSvgs = (result.alternateTrees ?? []).map((t, idx) =>
          renderParseTreeSvg(t, `Alternate Parse Tree #${idx + 2}`),
        );

        sendJson(res, 200, { ...result, treeSvg, alternateTreeSvgs: altSvgs });
        return;
      }

      if (req.method === "POST" && url === "/api/transform") {
        const body = await readJsonBody(req);
        const source = String(body.source ?? "");
        const kind = String(body.kind ?? "elim-lr");
        const grammar = parseGrammar(source);
        const resT = kind === "left-factor" ? leftFactor(grammar) : eliminateLeftRecursion(grammar);
        sendJson(res, 200, {
          changed: resT.changed,
          log: resT.log,
          source: formatGrammar(resT.grammar),
        });
        return;
      }

      if (req.method === "POST" && url === "/api/export") {
        const body = await readJsonBody(req);
        const source = String(body.source ?? "");
        const format = String(body.format ?? "ts");
        const grammar = parseGrammar(source);
        if (format === "dot") {
          const slr = buildSLR1Table(grammar);
          sendJson(res, 200, { content: exportAutomatonDot(slr.automaton), filename: `${grammar.name}.dot` });
        } else {
          sendJson(res, 200, {
            content: generateTypeScriptLL1Parser(grammar),
            filename: `${grammar.name.toLowerCase()}.parser.ts`,
          });
        }
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 400, { error: message });
    }
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`\n  SyntaxForge Web Studio running at http://127.0.0.1:${port}\n`);
  });
}
