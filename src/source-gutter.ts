// Optional line-number gutter + change-history bar for the Markdown source view.
// Marks unsaved edits in orange and lines saved during this session in green
// (Notepad++ / Scintilla style), and stays aligned with soft-wrapped lines.

const MAX_GUTTER_LINES = 5000;
const MAX_MEASURE_LINES = 2000;

export interface SourceGutter {
  /** Recompute line numbers & change markers (call after tab switch, load, or save). */
  refresh(original: string, saved: string): void;
  setEnabled(on: boolean): void;
}

type LineState = "clean" | "modified" | "saved";

/** Compute a simple per-line change status against the last saved and initial snapshots. */
function computeLineStates(current: string[], saved: string[], original: string[]): LineState[] {
  const states: LineState[] = new Array(current.length);
  for (let i = 0; i < current.length; i++) {
    const cur = current[i];
    const sav = i < saved.length ? saved[i] : undefined;
    const orig = i < original.length ? original[i] : undefined;
    if (cur !== sav) states[i] = "modified";
    else if (sav !== orig) states[i] = "saved";
    else states[i] = "clean";
  }
  return states;
}

export function attachSourceGutter(
  wrap: HTMLElement,
  ta: HTMLTextAreaElement,
  gutter: HTMLElement,
): SourceGutter {
  let enabled = false;
  let lastOriginal = "";
  let lastSaved = "";

  const measure = document.createElement("div");
  measure.className = "sg-measure";
  measure.setAttribute("aria-hidden", "true");
  wrap.appendChild(measure);

  const syncScroll = () => {
    gutter.scrollTop = ta.scrollTop;
  };

  const paint = () => {
    wrap.classList.toggle("has-gutter", enabled);
    gutter.hidden = !enabled;
    if (!enabled) return;

    const lines = ta.value.split("\n");
    if (lines.length > MAX_GUTTER_LINES) {
      gutter.innerHTML = "";
      return;
    }

    const states = computeLineStates(lines, lastSaved.split("\n"), lastOriginal.split("\n"));
    const cs = getComputedStyle(ta);
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    const contentWidth = Math.max(40, ta.clientWidth - padLeft - padRight);
    const lineHeight = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 15) * 1.7;

    let heights: number[] | null = null;
    if (lines.length <= MAX_MEASURE_LINES) {
      if (!ta.offsetParent || ta.clientWidth === 0) {
        requestAnimationFrame(paint);
      } else {
        measure.style.width = `${contentWidth}px`;
        measure.style.font = cs.font;
        measure.style.lineHeight = cs.lineHeight;
        measure.style.tabSize = cs.tabSize;
        const frag = document.createDocumentFragment();
        for (const line of lines) {
          const row = document.createElement("div");
          row.textContent = line || " ";
          frag.appendChild(row);
        }
        measure.replaceChildren(frag);
        heights = new Array(lines.length);
        const children = measure.children;
        for (let i = 0; i < children.length; i++) {
          heights[i] = Math.max(lineHeight, (children[i] as HTMLElement).offsetHeight);
        }
        measure.replaceChildren();
      }
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i++) {
      const el = document.createElement("div");
      el.className =
        states[i] === "modified"
          ? "sg-line sg-modified"
          : states[i] === "saved"
            ? "sg-line sg-saved"
            : "sg-line";
      el.textContent = String(i + 1);
      if (heights) el.style.height = `${heights[i]}px`;
      frag.appendChild(el);
    }
    gutter.replaceChildren(frag);
    gutter.style.paddingTop = cs.paddingTop;
    gutter.style.paddingBottom = cs.paddingBottom;
    syncScroll();
  };

  ta.addEventListener("input", paint);
  ta.addEventListener("scroll", syncScroll);
  new ResizeObserver(() => {
    if (!enabled || !ta.offsetParent) return;
    paint();
  }).observe(ta);

  return {
    refresh(original: string, saved: string) {
      lastOriginal = original;
      lastSaved = saved;
      paint();
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      paint();
    },
  };
}

export interface EditorGutter {
  /** Recompute block numbers & change markers in the WYSIWYG editor. */
  refresh(tabId: string, savedTick?: boolean): void;
  setEnabled(on: boolean): void;
}

/** Lightweight block-number + orange/green change-history gutter for the WYSIWYG editor.
 *  Lives inside `#editor` as an `aria-hidden` overlay so it scrolls natively with the document. */
export function attachEditorGutter(editorHost: HTMLElement): EditorGutter {
  let enabled = false;
  let activeTabId = "";
  const originals = new Map<string, string[]>();
  const savedMap = new Map<string, string[]>();

  const gutter = document.createElement("div");
  gutter.id = "editor-gutter";
  gutter.setAttribute("aria-hidden", "true");
  gutter.hidden = true;
  editorHost.appendChild(gutter);

  const readBlocks = (): { els: HTMLElement[]; texts: string[] } => {
    const pm = editorHost.querySelector<HTMLElement>(".milkdown .ProseMirror");
    if (!pm) return { els: [], texts: [] };
    const els = Array.from(pm.children) as HTMLElement[];
    return { els, texts: els.map((el) => el.textContent ?? "") };
  };

  let raf = 0;
  const paint = () => {
    raf = 0;
    editorHost.classList.toggle("has-gutter", enabled);
    gutter.hidden = !enabled;
    if (!enabled) return;

    const { els, texts } = readBlocks();
    if (!els.length) {
      gutter.replaceChildren();
      return;
    }

    if (activeTabId && !originals.has(activeTabId)) {
      originals.set(activeTabId, [...texts]);
      savedMap.set(activeTabId, [...texts]);
    }
    const orig = originals.get(activeTabId) ?? texts;
    const sav = savedMap.get(activeTabId) ?? texts;
    const states = computeLineStates(texts, sav, orig);

    const hostRect = editorHost.getBoundingClientRect();
    const scrollTop = editorHost.scrollTop;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      const top = Math.round(r.top - hostRect.top + scrollTop);
      const height = Math.max(18, Math.round(r.height));
      const row = document.createElement("div");
      row.className =
        states[i] === "modified"
          ? "eg-line sg-modified"
          : states[i] === "saved"
            ? "eg-line sg-saved"
            : "eg-line";
      row.style.top = `${top}px`;
      row.style.height = `${height}px`;
      row.textContent = String(i + 1);
      frag.appendChild(row);
    }
    gutter.style.height = `${editorHost.scrollHeight}px`;
    gutter.replaceChildren(frag);
  };

  const schedulePaint = () => {
    if (!enabled) return;
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paint);
  };

  new ResizeObserver(() => {
    if (enabled && !editorHost.hidden) schedulePaint();
  }).observe(editorHost);

  return {
    refresh(tabId: string, savedTick = false) {
      activeTabId = tabId;
      if (savedTick && tabId) {
        const { texts } = readBlocks();
        if (!originals.has(tabId)) originals.set(tabId, [...texts]);
        savedMap.set(tabId, [...texts]);
      }
      schedulePaint();
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      if (!on) {
        editorHost.classList.remove("has-gutter");
        gutter.hidden = true;
      } else {
        schedulePaint();
      }
    },
  };
}
