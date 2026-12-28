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
