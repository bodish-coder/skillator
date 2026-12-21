// F305 — dev-browser-style ARIA snapshot with stable refs (loopback fixtures only).

const INTERACTIVE =
  'button,a[href],input,select,textarea,summary,[role="button"],[role="link"],[role="menuitem"]';

/**
 * @param {import('playwright').Page} page
 * @returns {Promise<{ text: string, refs: Record<string, string> }>}
 */
export async function captureAriaRefs(page) {
  return page.evaluate(selector => {
    /** @type {Record<string, string>} */
    const refs = {};
    let n = 0;
    const lines = [];
    const mark = el => {
      const id = `e${++n}`;
      el.setAttribute('data-bqa-ref', id);
      refs[id] = `[data-bqa-ref="${id}"]`;
      return id;
    };
    const label = el => {
      const aria = el.getAttribute('aria-label');
      if (aria) return aria.trim();
      if (el.labels?.length) return el.labels[0].innerText.trim();
      const text = el.innerText?.trim();
      if (text) return text.slice(0, 80);
      return el.tagName.toLowerCase();
    };
    for (const el of document.querySelectorAll(selector)) {
      if (!(el instanceof HTMLElement) || !el.offsetParent && el.tagName !== 'INPUT') continue;
      const ref = mark(el);
      const role = el.getAttribute('role') || el.tagName.toLowerCase();
      lines.push(`- ${role} "${label(el)}" [ref=${ref}]`);
    }
    return { text: lines.join('\n') || '(no interactive elements)', refs };
  }, INTERACTIVE);
}

export function refSelector(ref, refMap) {
  const sel = refMap[ref];
  if (!sel) throw new Error(`Browser QA: unknown ref ${ref}`);
  return sel;
}