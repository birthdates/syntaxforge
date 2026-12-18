import { formatLRItem } from "../engines/lr.js";
import { EPSILON, type Grammar, type LRAutomaton, type ParseTreeNode } from "../grammar/types.js";

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function estimateTextWidth(text: string, fontSize = 12): number {
  return Math.max(24, text.length * fontSize * 0.62 + 16);
}

/**
 * Renders crisp dark-mode SVG railroad syntax diagrams for all nonterminals
 * in a grammar.
 */
export function renderRailroadSvg(grammar: Grammar): string {
  const ntSet = new Set(grammar.nonterminals);
  const grouped = new Map<string, string[][]>();
  for (const nt of grammar.nonterminals) grouped.set(nt, []);
  for (const p of grammar.productions) {
    if (!grouped.has(p.lhs)) grouped.set(p.lhs, []);
    grouped.get(p.lhs)!.push(p.rhs);
  }

  const paddingX = 32;
  const paddingY = 28;
  const rowGap = 40;
  const altGap = 38;
  const boxH = 28;

  const sections: Array<{
    lhs: string;
    width: number;
    height: number;
    alts: Array<{ rhs: string[]; width: number }>;
  }> = [];

  let maxWidth = 560;
  let totalHeight = paddingY;

  for (const [lhs, alts] of grouped) {
    if (alts.length === 0) continue;
    const measuredAlts = alts.map((rhs) => {
      if (rhs.length === 0) return { rhs, width: 52 };
      const sum = rhs.reduce((acc, sym) => acc + estimateTextWidth(sym, 12) + 18, 0);
      return { rhs, width: sum + 12 };
    });
    const innerMax = Math.max(...measuredAlts.map((a) => a.width), 160);
    const secW = innerMax + 110;
    const secH = 34 + measuredAlts.length * altGap + 10;
    if (secW + paddingX * 2 > maxWidth) maxWidth = secW + paddingX * 2;
    sections.push({ lhs, width: secW, height: secH, alts: measuredAlts });
    totalHeight += secH + rowGap * 0.6;
  }

  totalHeight = Math.max(totalHeight + 16, 180);

  const svgParts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${maxWidth} ${totalHeight}" width="${maxWidth}" height="${totalHeight}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace">`,
    `<defs>`,
    `  <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `    <stop offset="0%" stop-color="#0d1117"/>`,
    `    <stop offset="100%" stop-color="#111827"/>`,
    `  </linearGradient>`,
    `</defs>`,
    `<rect width="100%" height="100%" rx="12" fill="url(#bgGrad)" stroke="#30363d"/>`,
    `<text x="${paddingX}" y="26" fill="#e6edf3" font-size="14" font-weight="700">${esc(grammar.name)} — Railroad Diagrams</text>`,
    `<text x="${maxWidth - paddingX}" y="26" fill="#8b949e" font-size="11" text-anchor="end">SyntaxForge</text>`,
  ];

  let curY = 48;
  for (const sec of sections) {
    svgParts.push(
      `<rect x="${paddingX}" y="${curY}" width="${maxWidth - paddingX * 2}" height="${sec.height}" rx="10" fill="#161b22" stroke="#262c36"/>`,
      `<text x="${paddingX + 16}" y="${curY + 22}" fill="#79c0ff" font-size="13" font-weight="700">${esc(sec.lhs)}</text>`,
    );

    const railLeft = paddingX + 34;
    const railRight = maxWidth - paddingX - 34;
    const firstRailY = curY + 50;

    // Main vertical trunk connectors if multiple alternatives
    if (sec.alts.length > 1) {
      const lastRailY = firstRailY + (sec.alts.length - 1) * altGap;
      svgParts.push(
        `<line x1="${railLeft}" y1="${firstRailY}" x2="${railLeft}" y2="${lastRailY}" stroke="#484f58" stroke-width="2"/>`,
        `<line x1="${railRight}" y1="${firstRailY}" x2="${railRight}" y2="${lastRailY}" stroke="#484f58" stroke-width="2"/>`,
      );
    }

    // Start & end dots
    svgParts.push(
      `<circle cx="${railLeft - 12}" cy="${firstRailY}" r="4" fill="#3fb950"/>`,
      `<line x1="${railLeft - 8}" y1="${firstRailY}" x2="${railLeft}" y2="${firstRailY}" stroke="#484f58" stroke-width="2"/>`,
      `<line x1="${railRight}" y1="${firstRailY}" x2="${railRight + 8}" y2="${firstRailY}" stroke="#484f58" stroke-width="2"/>`,
      `<circle cx="${railRight + 12}" cy="${firstRailY}" r="4" fill="#f78166"/>`,
    );

    sec.alts.forEach((alt, idx) => {
      const y = firstRailY + idx * altGap;
      svgParts.push(
        `<line x1="${railLeft}" y1="${y}" x2="${railRight}" y2="${y}" stroke="#484f58" stroke-width="2"/>`,
      );

      if (alt.rhs.length === 0) {
        const midX = (railLeft + railRight) / 2;
        svgParts.push(
          `<rect x="${midX - 24}" y="${y - 12}" width="48" height="24" rx="12" fill="#21262d" stroke="#6e7681" stroke-dasharray="3,2"/>`,
          `<text x="${midX}" y="${y + 4}" fill="#8b949e" font-size="11" text-anchor="middle">${EPSILON}</text>`,
        );
        return;
      }

      const contentW = alt.rhs.reduce((acc, s) => acc + estimateTextWidth(s, 12) + 16, -16);
      let x = (railLeft + railRight - contentW) / 2;

      for (const sym of alt.rhs) {
        const w = estimateTextWidth(sym, 12);
        const isNt = ntSet.has(sym);
        const rx = isNt ? 4 : boxH / 2;
        const fill = isNt ? "#1f324a" : "#1f3628";
        const stroke = isNt ? "#58a6ff" : "#3fb950";
        const color = isNt ? "#c9e2ff" : "#aff5b4";
        svgParts.push(
          `<rect x="${x}" y="${y - boxH / 2}" width="${w}" height="${boxH}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
          `<text x="${x + w / 2}" y="${y + 4}" fill="${color}" font-size="12" text-anchor="middle">${esc(sym)}</text>`,
        );
        x += w + 16;
      }
    });

    curY += sec.height + rowGap * 0.6;
  }

  svgParts.push(`</svg>`);
  return svgParts.join("\n");
}

/**
 * Renders an interactive-ready SVG graph of the LR(0) state automaton
 * using a clean BFS-layered layout.
 */
export function renderAutomatonSvg(
  automaton: LRAutomaton,
  conflictStateIds: Set<number> = new Set(),
): string {
  const aug = automaton.augmentedGrammar;
  const states = automaton.states;

  // BFS layering from state 0
  const layerOf = new Map<number, number>([[0, 0]]);
  const queue: number[] = [0];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const layer = layerOf.get(id)!;
    for (const [, target] of states[id].transitions) {
      if (!layerOf.has(target)) {
        layerOf.set(target, layer + 1);
        queue.push(target);
      }
    }
  }

  const layers = new Map<number, number[]>();
  for (const state of states) {
    const l = layerOf.get(state.id) ?? 0;
    if (!layers.has(l)) layers.set(l, []);
    layers.get(l)!.push(state.id);
  }

  const nodePositions = new Map<number, { x: number; y: number; w: number; h: number }>();
  const colGap = 250;
  const rowGap = 28;
  const padX = 36;
  const padY = 64;

  let maxX = 640;
  let maxY = 260;

  const sortedLayers = [...layers.entries()].sort((a, b) => a[0] - b[0]);
  for (const [layerIdx, ids] of sortedLayers) {
    let curY = padY;
    for (const id of ids) {
      const state = states[id];
      const itemTexts = state.items.map((it) => formatLRItem(it, aug));
      const longest = Math.max(12, ...itemTexts.map((t) => t.length));
      const w = Math.min(240, Math.max(150, longest * 6.8 + 24));
      const shown = itemTexts.slice(0, 6);
      const extra = itemTexts.length > 6 ? 1 : 0;
      const h = 32 + (shown.length + extra) * 15 + 10;
      const x = padX + layerIdx * colGap;
      nodePositions.set(id, { x, y: curY, w, h });
      curY += h + rowGap;
      if (x + w + padX > maxX) maxX = x + w + padX;
      if (curY + padY > maxY) maxY = curY + padY;
    }
  }

  const svg: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${maxX} ${maxY}" width="${maxX}" height="${maxY}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace">`,
    `<defs>`,
    `  <marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">`,
    `    <polygon points="0 0, 8 3, 0 6" fill="#58a6ff"/>`,
    `  </marker>`,
    `</defs>`,
    `<rect width="100%" height="100%" rx="12" fill="#0d1117" stroke="#30363d"/>`,
    `<text x="${padX}" y="30" fill="#e6edf3" font-size="14" font-weight="700">${esc(aug.name)} — LR(0) Automaton (${states.length} states)</text>`,
    `<text x="${maxX - padX}" y="30" fill="#8b949e" font-size="11" text-anchor="end">Red border = SLR(1) conflict</text>`,
  ];

  // Edges first
  for (const state of states) {
    const from = nodePositions.get(state.id)!;
    for (const [sym, targetId] of state.transitions) {
      const to = nodePositions.get(targetId)!;
      const x1 = from.x + from.w;
      const y1 = from.y + from.h / 2;
      const x2 = to.x;
      const y2 = to.y + to.h / 2;
      const isBack = targetId <= state.id && to.x <= from.x;

      if (isBack) {
        const arcY = Math.min(from.y, to.y) - 24;
        const cx = (x1 + x2) / 2;
        svg.push(
          `<path d="M ${from.x + from.w / 2} ${from.y} Q ${cx} ${arcY} ${to.x + to.w / 2} ${to.y}" fill="none" stroke="#8b949e" stroke-width="1.3" stroke-dasharray="4,3" marker-end="url(#arrow)"/>`,
          `<text x="${cx}" y="${Math.max(46, arcY + 4)}" fill="#f2cc60" font-size="10" text-anchor="middle">${esc(sym)}</text>`,
        );
      } else {
        const midX = (x1 + x2) / 2;
        svg.push(
          `<path d="M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}" fill="none" stroke="#58a6ff" stroke-width="1.4" opacity="0.8" marker-end="url(#arrow)"/>`,
          `<rect x="${midX - Math.max(12, sym.length * 4)}" y="${(y1 + y2) / 2 - 9}" width="${Math.max(24, sym.length * 8)}" height="16" rx="4" fill="#0d1117" stroke="#30363d"/>`,
          `<text x="${midX}" y="${(y1 + y2) / 2 + 3}" fill="#79c0ff" font-size="10" text-anchor="middle">${esc(sym)}</text>`,
        );
      }
    }
  }

  // State cards
  for (const state of states) {
    const pos = nodePositions.get(state.id)!;
    const hasConflict = conflictStateIds.has(state.id);
    const border = hasConflict ? "#f85149" : state.id === 0 ? "#3fb950" : "#30363d";
    const headerFill = hasConflict ? "#3b181a" : state.id === 0 ? "#132c1d" : "#1f242c";

    svg.push(
      `<g class="lr-state" data-state-id="${state.id}">`,
      `<rect x="${pos.x}" y="${pos.y}" width="${pos.w}" height="${pos.h}" rx="8" fill="#161b22" stroke="${border}" stroke-width="${hasConflict ? 2 : 1.4}"/>`,
      `<path d="M ${pos.x} ${pos.y + 8} Q ${pos.x} ${pos.y} ${pos.x + 8} ${pos.y} H ${pos.x + pos.w - 8} Q ${pos.x + pos.w} ${pos.y} ${pos.x + pos.w} ${pos.y + 8} V ${pos.y + 24} H ${pos.x} Z" fill="${headerFill}"/>`,
      `<text x="${pos.x + 10}" y="${pos.y + 16}" fill="${hasConflict ? "#ffa198" : "#e6edf3"}" font-size="11" font-weight="700">State I${state.id}${hasConflict ? " ⚠" : ""}</text>`,
    );

    const shown = state.items.slice(0, 6);
    shown.forEach((it, idx) => {
      const txt = formatLRItem(it, aug);
      const clipped = txt.length > 30 ? txt.slice(0, 29) + "…" : txt;
      svg.push(
        `<text x="${pos.x + 10}" y="${pos.y + 42 + idx * 15}" fill="#c9d1d9" font-size="10">${esc(clipped)}</text>`,
      );
    });

    if (state.items.length > 6) {
      svg.push(
        `<text x="${pos.x + 10}" y="${pos.y + 42 + 6 * 15}" fill="#8b949e" font-size="10">+${state.items.length - 6} more items…</text>`,
      );
    }

    svg.push(`</g>`);
  }

  svg.push(`</svg>`);
  return svg.join("\n");
}

/**
 * Renders a hierarchical Parse Tree / CST as a crisp dark-mode SVG.
 */
export function renderParseTreeSvg(tree: ParseTreeNode, title = "Concrete Syntax Tree"): string {
  interface LayoutNode {
    node: ParseTreeNode;
    x: number;
    y: number;
    children: LayoutNode[];
  }

  const levelGap = 68;
  const leafGap = 78;
  let leafIndex = 0;
  let maxDepth = 0;

  const layout = (node: ParseTreeNode, depth: number): LayoutNode => {
    if (depth > maxDepth) maxDepth = depth;
    if (node.children.length === 0) {
      const x = 48 + leafIndex * leafGap;
      leafIndex++;
      return { node, x, y: 66 + depth * levelGap, children: [] };
    }
    const children = node.children.map((ch) => layout(ch, depth + 1));
    const minX = children[0].x;
    const maxX = children[children.length - 1].x;
    return { node, x: (minX + maxX) / 2, y: 66 + depth * levelGap, children };
  };

  const root = layout(tree, 0);
  const width = Math.max(480, leafIndex * leafGap + 64);
  const height = Math.max(200, 110 + maxDepth * levelGap);

  const svg: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace">`,
    `<rect width="100%" height="100%" rx="12" fill="#0d1117" stroke="#30363d"/>`,
    `<text x="24" y="28" fill="#e6edf3" font-size="13" font-weight="700">${esc(title)}</text>`,
  ];

  const drawEdges = (ln: LayoutNode): void => {
    for (const ch of ln.children) {
      svg.push(
        `<path d="M ${ln.x} ${ln.y + 14} C ${ln.x} ${(ln.y + ch.y) / 2}, ${ch.x} ${(ln.y + ch.y) / 2}, ${ch.x} ${ch.y - 14}" fill="none" stroke="#484f58" stroke-width="1.5"/>`,
      );
      drawEdges(ch);
    }
  };

  const drawNodes = (ln: LayoutNode): void => {
    const label = ln.node.symbol;
    const w = estimateTextWidth(label, 11);
    const isNt = ln.node.kind === "nonterminal";
    const isEps = ln.node.kind === "epsilon";
    const fill = isNt ? "#1f324a" : isEps ? "#21262d" : "#1f3628";
    const stroke = isNt ? "#58a6ff" : isEps ? "#6e7681" : "#3fb950";
    const color = isNt ? "#c9e2ff" : isEps ? "#8b949e" : "#aff5b4";

    svg.push(
      `<rect x="${ln.x - w / 2}" y="${ln.y - 14}" width="${w}" height="28" rx="${isNt ? 6 : 14}" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>`,
      `<text x="${ln.x}" y="${ln.y + 4}" fill="${color}" font-size="11" font-weight="${isNt ? "700" : "500"}" text-anchor="middle">${esc(label)}</text>`,
    );

    for (const ch of ln.children) {
      drawNodes(ch);
    }
  };

  drawEdges(root);
  drawNodes(root);
  svg.push(`</svg>`);
  return svg.join("\n");
}
