// Mermaid diagrams (flowcharts and the other diagram types) in ```mermaid code blocks. The library is large, so it
// is only loaded when a document contains such a block.
import type { Mermaid } from "mermaid";

// Two engines: Pele (smaller, faster, own layout, colours from CSS variables) and the Mermaid library. With "pele" a diagram
// Pele cannot draw is handed to Mermaid.
export type DiagramEngine = "pele" | "mermaid";
let engine: DiagramEngine = "pele";

export function setDiagramEngine(value: string | undefined): void {
  engine = value === "mermaid" ? "mermaid" : "pele";
}

async function renderPele(source: string): Promise<string> {
  const { renderAsync } = await import("pele/lazy");
  const { svg } = await renderAsync(source);
  return svg;
}

let loading: Promise<Mermaid> | null = null;
let configuredTheme = "";
let counter = 0;

export function isMermaidLanguage(language: string): boolean {
  return language.toLowerCase() === "mermaid";
}

function errorBox(message: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "mermaid-error";
  box.textContent = message;
  return box;
}

/** Draw `source` and hand the SVG (or an error message) to `apply`. */
export function renderMermaid(source: string, apply: (value: string | HTMLElement | null) => void): void {
  void (async () => {
    const id = `mowl-mermaid-${++counter}`;
    try {
      if (engine === "pele") {
        try {
          apply(await renderPele(source));
          return;
        } catch {
          // not supported by Pele (or a syntax error): let Mermaid try, it also produces the error message
        }
      }
      loading ??= import("mermaid").then((m) => m.default);
      const mermaid = await loading;
      const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "default";
      if (theme !== configuredTheme) {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme,
          htmlLabels: false,
          flowchart: { htmlLabels: false },
        });
        configuredTheme = theme;
      }
      const { svg } = await mermaid.render(id, source);
      apply(svg);
    } catch (e) {
      document.getElementById(`d${id}`)?.remove(); // mermaid leaves its error picture in the page
      apply(errorBox(e instanceof Error ? e.message.split("\n")[0] : String(e)));
    }
  })();
}

// --- files that consist of one bare diagram (no ``` fence), e.g. Pele.md or *.mmd -------------------------------

const EXACT_HEADERS = new Set([
  "sequenceDiagram", "classDiagram", "classDiagram-v2", "stateDiagram", "stateDiagram-v2", "erDiagram", "quadrantChart",
  "xychart-beta", "xychart", "requirementDiagram", "gitGraph", "radar-beta", "radar", "packet-beta", "packet", "sankey-beta",
  "sankey", "block-beta", "block", "architecture-beta", "C4Context", "C4Container", "C4Component", "C4Dynamic",
  "C4Deployment", "flowchart-elk", "treemap-beta", "zenuml",
]);
const PLAIN_HEADERS = new Set(["flowchart", "graph", "pie", "gantt", "mindmap", "timeline", "journey", "kanban"]);

/** True if `text` is the source of exactly one Mermaid diagram. Everyday words such as "graph" or "timeline" only count with the arguments Mermaid allows, so ordinary prose is not mistaken for a diagram. */
export function isBareMermaid(text: string): boolean {
  if (/```|~~~/.test(text)) return false;
  let inFrontMatter = false;
  let frontMatterDone = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    if (!frontMatterDone && line === "---") {
      inFrontMatter = frontMatterDone = true;
      continue;
    }
    if (inFrontMatter) {
      if (line === "---") inFrontMatter = false;
      continue;
    }
    const [word, ...rest] = line.split(/[\s;]+/);
    if (EXACT_HEADERS.has(word)) return true;
    if (!PLAIN_HEADERS.has(word)) return false;
    const arg = rest[0] ?? "";
    if (!arg) return true;
    if (word === "flowchart" || word === "graph") return ["TD", "TB", "BT", "LR", "RL"].includes(arg);
    return ["showData", "title", "dateFormat"].includes(arg);
  }
  return false;
}

const FENCE_OPEN = "```mermaid\n";
const FENCE_CLOSE = "\n```\n";

export function wrapBareMermaid(text: string): string {
  return FENCE_OPEN + text.replace(/\r\n/g, "\n").replace(/\s+$/, "") + FENCE_CLOSE;
}

/** Undo `wrapBareMermaid`: the document is exactly one mermaid block. Returns null if the user has added anything else. */
export function unwrapBareMermaid(md: string): string | null {
  const m = /^```mermaid\r?\n([\s\S]*?)\r?\n```\s*$/.exec(md);
  return m && !m[1].includes("```") ? m[1] + "\n" : null;
}
