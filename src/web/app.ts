interface Preset {
  id: string;
  label: string;
  description: string;
  source: string;
  sampleInput: string;
}

interface AnalyzeResponse {
  grammar: {
    name: string;
    startSymbol: string;
    nonterminals: string[];
    terminals: string[];
    productions: Array<{ id: number; lhs: string; rhs: string[] }>;
  };
  validation: {
    valid: boolean;
    diagnostics: Array<{ code: string; severity: string; message: string }>;
  };
  sets: {
    nullable: string[];
    first: Record<string, string[]>;
    follow: Record<string, string[]>;
    firstWitnesses: Record<string, Array<{ terminal: string; reason: string }>>;
    followWitnesses: Record<string, Array<{ terminal: string; reason: string }>>;
  };
  ll1: {
    isLL1: boolean;
    terminals: string[];
    nonterminals: string[];
    entries: Record<string, Record<string, number[]>>;
    conflicts: Array<{ nonterminal: string; terminal: string; kind: string }>;
  };
  slr1: {
    isSLR1: boolean;
    stateCount: number;
    terminals: string[];
    nonterminals: string[];
    actions: Record<number, Record<string, string[]>>;
    goto: Record<number, Record<string, number>>;
    conflicts: Array<{ stateId: number; terminal: string; kind: string; counterexample?: string[] }>;
    states: Array<{ id: number; items: string[] }>;
  };
  svgs: {
    railroad: string;
    automaton: string;
  };
  error?: string;
}

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

let presets: Preset[] = [];
let activeStepIdx = 0;

function activateTab(tabName: string): void {
  document.querySelectorAll(".tab").forEach((b) => {
    b.classList.toggle("active", (b as HTMLElement).dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-content").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabName}`);
  });
}

function renderSets(data: AnalyzeResponse): void {
  const nullSet = new Set(data.sets.nullable);
  const rows = data.grammar.nonterminals
    .map((nt) => {
      const first = (data.sets.first[nt] ?? []).join(", ");
      const follow = (data.sets.follow[nt] ?? []).join(", ");
      const fw = (data.sets.firstWitnesses[nt] ?? []).map((w) => `${w.terminal}: ${w.reason}`).join("&#10;");
      const gw = (data.sets.followWitnesses[nt] ?? []).map((w) => `${w.terminal}: ${w.reason}`).join("&#10;");
      return `<tr>
        <td><strong>${esc(nt)}</strong></td>
        <td>${nullSet.has(nt) ? "yes" : "no"}</td>
        <td title="${fw}">{ ${esc(first)} }</td>
        <td title="${gw}">{ ${esc(follow)} }</td>
      </tr>`;
    })
    .join("");
  el("tab-sets").innerHTML = `
    <p style="color:#8b949e;font-size:12px;margin-top:0">Hover over any FIRST or FOLLOW cell to inspect its provenance witness.</p>
    <table>
      <thead><tr><th>Nonterminal</th><th>Nullable</th><th>FIRST</th><th>FOLLOW</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderLL1(data: AnalyzeResponse): void {
  const head = data.ll1.terminals.map((t) => `<th>${esc(t)}</th>`).join("");
  const body = data.ll1.nonterminals
    .map((nt) => {
      const cells = data.ll1.terminals
        .map((t) => {
          const ids = data.ll1.entries[nt]?.[t] ?? [];
          if (ids.length === 0) return `<td></td>`;
          const text = ids
            .map((id) => {
              const p = data.grammar.productions[id];
              return `${p.lhs}→${p.rhs.length ? p.rhs.join(" ") : "ε"}`;
            })
            .join("<br>");
          return `<td class="${ids.length > 1 ? "conflict" : ""}">${esc(text).replace(/&lt;br&gt;/g, "<br>")}</td>`;
        })
        .join("");
      return `<tr><th>${esc(nt)}</th>${cells}</tr>`;
    })
    .join("");
  el("tab-ll1").innerHTML = `<table><thead><tr><th>NT</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function renderSLR(data: AnalyzeResponse): void {
  const termHead = data.slr1.terminals.map((t) => `<th>${esc(t)}</th>`).join("");
  const ntHead = data.slr1.nonterminals.map((nt) => `<th>${esc(nt)}</th>`).join("");
  const rows = data.slr1.states
    .map((s) => {
      const aCells = data.slr1.terminals
        .map((t) => {
          const acts = data.slr1.actions[s.id]?.[t] ?? [];
          return `<td class="${acts.length > 1 ? "conflict" : ""}">${esc(acts.join(" / "))}</td>`;
        })
        .join("");
      const gCells = data.slr1.nonterminals
        .map((nt) => {
          const g = data.slr1.goto[s.id]?.[nt];
          return `<td>${g !== undefined ? g : ""}</td>`;
        })
        .join("");
      return `<tr><th>I${s.id}</th>${aCells}${gCells}</tr>`;
    })
    .join("");

  const conflictHtml =
    data.slr1.conflicts.length > 0
      ? `<div style="margin-bottom:12px;color:#ffa198;font-family:var(--mono);font-size:12px">
          ${data.slr1.conflicts
            .map(
              (c) =>
                `<div>⚠ State I${c.stateId} on '${esc(c.terminal)}': ${esc(c.kind)}${
                  c.counterexample?.length ? ` (witness: ${esc(c.counterexample.join(" "))})` : ""
                }</div>`,
            )
            .join("")}
        </div>`
      : "";

  el("tab-slr").innerHTML = `${conflictHtml}<table><thead><tr><th>State</th>${termHead}${ntHead}</tr></thead><tbody>${rows}</tbody></table>`;
}

async function analyze(): Promise<void> {
  const source = el<HTMLTextAreaElement>("grammarInput").value;
  const resp = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source }),
  });
  const data = (await resp.json()) as AnalyzeResponse;
  if (!resp.ok || data.error) {
    el("statusBadges").innerHTML = `<span class="badge err">Syntax Error</span>`;
    el("diagnosticsBar").innerHTML = `<div class="diag-item error">${esc(data.error ?? "Failed to analyze")}</div>`;
    return;
  }

  el("statusBadges").innerHTML =
    `<span class="badge ${data.ll1.isLL1 ? "ok" : "err"}">LL(1) ${data.ll1.isLL1 ? "OK" : `${data.ll1.conflicts.length}⚠`}</span>` +
    `<span class="badge ${data.slr1.isSLR1 ? "ok" : "warn"}">SLR(1) ${data.slr1.isSLR1 ? "OK" : `${data.slr1.conflicts.length}⚠`}</span>`;

  if (data.validation.diagnostics.length === 0) {
    el("diagnosticsBar").innerHTML = `<div class="diag-item ok">✓ Grammar valid — no structural warnings.</div>`;
  } else {
    el("diagnosticsBar").innerHTML = data.validation.diagnostics
      .map((d) => `<div class="diag-item ${d.severity}">[${esc(d.code)}] ${esc(d.message)}</div>`)
      .join("");
  }

  renderSets(data);
  renderLL1(data);
  renderSLR(data);
  el("tab-automaton").innerHTML = `<div class="svg-wrap">${data.svgs.automaton}</div>`;
  el("tab-railroad").innerHTML = `<div class="svg-wrap">${data.svgs.railroad}</div>`;
}

async function runParse(): Promise<void> {
  const source = el<HTMLTextAreaElement>("grammarInput").value;
  const input = el<HTMLInputElement>("tokenInput").value;
  const engine = el<HTMLSelectElement>("engineSelect").value;
  const resp = await fetch("/api/parse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source, input, engine }),
  });
  const data = await resp.json();
  activateTab("trace");

  if (!resp.ok || data.error && !data.steps) {
    el("tab-trace").innerHTML = `<div class="diag-item error">${esc(data.error ?? "Parse failed")}</div>`;
    return;
  }

  const steps: Array<{ step: number; action: string; stack: string[]; remainingInput: string[]; detail: string; error?: boolean }> =
    data.steps ?? [];
  activeStepIdx = 0;

  const summary = `
    <div class="trace-summary">
      <div>
        <strong>${esc(data.engine)}</strong> —
        <span class="badge ${data.accepted ? "ok" : "err"}">${data.accepted ? "ACCEPTED" : "REJECTED"}</span>
        ${data.ambiguous ? `<span class="badge warn">AMBIGUOUS (${data.parseCount}+ parses)</span>` : ""}
      </div>
      <div style="font-size:12px;color:#8b949e">${steps.length} trace steps</div>
    </div>`;

  const trees = [data.treeSvg, ...(data.alternateTreeSvgs ?? [])]
    .filter(Boolean)
    .map((svg: string) => `<div class="svg-wrap">${svg}</div>`)
    .join("");

  const rows = steps
    .map(
      (s, idx) => `<tr data-step="${idx}" class="${idx === 0 ? "active-step" : ""}">
        <td>${s.step}</td>
        <td>${esc(s.action)}</td>
        <td>${esc(s.stack.join(" "))}</td>
        <td>${esc(s.remainingInput.join(" "))}</td>
        <td>${esc(s.detail)}</td>
      </tr>`,
    )
    .join("");

  el("tab-trace").innerHTML = `
    ${summary}
    ${data.error ? `<div class="diag-item error" style="margin-bottom:10px">${esc(data.error)}</div>` : ""}
    ${trees}
    <div class="step-controls">
      <button id="stepPrev" class="btn secondary small">◀ Prev</button>
      <button id="stepNext" class="btn secondary small">Next ▶</button>
      <span id="stepCounter" style="font-size:12px;color:#8b949e">Step ${steps.length ? 1 : 0} / ${steps.length}</span>
    </div>
    <table>
      <thead><tr><th>#</th><th>Action</th><th>Stack</th><th>Input</th><th>Detail</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;

  const updateHighlight = (): void => {
    document.querySelectorAll("#tab-trace tr[data-step]").forEach((tr) => {
      tr.classList.toggle("active-step", Number((tr as HTMLElement).dataset.step) === activeStepIdx);
    });
    const counter = document.getElementById("stepCounter");
    if (counter) counter.textContent = `Step ${steps.length ? activeStepIdx + 1 : 0} / ${steps.length}`;
  };

  document.getElementById("stepPrev")?.addEventListener("click", () => {
    if (activeStepIdx > 0) {
      activeStepIdx--;
      updateHighlight();
    }
  });
  document.getElementById("stepNext")?.addEventListener("click", () => {
    if (activeStepIdx < steps.length - 1) {
      activeStepIdx++;
      updateHighlight();
    }
  });
}

async function transform(kind: string): Promise<void> {
  const source = el<HTMLTextAreaElement>("grammarInput").value;
  const resp = await fetch("/api/transform", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source, kind }),
  });
  const data = await resp.json();
  if (resp.ok && data.source) {
    el<HTMLTextAreaElement>("grammarInput").value = data.source;
    await analyze();
  }
}

async function exportTS(): Promise<void> {
  const source = el<HTMLTextAreaElement>("grammarInput").value;
  const resp = await fetch("/api/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source, format: "ts" }),
  });
  const data = await resp.json();
  el("modalTitle").textContent = resp.ok ? `Export: ${data.filename}` : "Export Error";
  el("modalCode").textContent = resp.ok ? data.content : data.error;
  el("modal").classList.remove("hidden");
}

async function init(): Promise<void> {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => activateTab((btn as HTMLElement).dataset.tab!));
  });

  el("btnAnalyze").addEventListener("click", () => void analyze());
  el("btnParse").addEventListener("click", () => void runParse());
  el("btnElimLR").addEventListener("click", () => void transform("elim-lr"));
  el("btnLeftFactor").addEventListener("click", () => void transform("left-factor"));
  el("btnExportTS").addEventListener("click", () => void exportTS());
  el("modalClose").addEventListener("click", () => el("modal").classList.add("hidden"));

  const resp = await fetch("/api/presets");
  presets = (await resp.json()) as Preset[];
  const sel = el<HTMLSelectElement>("presetSelect");
  sel.innerHTML = presets.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join("");
  sel.addEventListener("change", () => {
    const p = presets.find((x) => x.id === sel.value);
    if (!p) return;
    el<HTMLTextAreaElement>("grammarInput").value = p.source;
    el<HTMLInputElement>("tokenInput").value = p.sampleInput;
    void analyze();
  });

  if (presets[0]) {
    el<HTMLTextAreaElement>("grammarInput").value = presets[0].source;
    el<HTMLInputElement>("tokenInput").value = presets[0].sampleInput;
    await analyze();
    await runParse();
  }
}

void init();
