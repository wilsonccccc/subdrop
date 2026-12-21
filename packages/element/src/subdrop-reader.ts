// XSS-safe <subdrop-reader> web component (VERIFY A11).
// Every interpolated attribute and text node is strictly escaped; numeric values coerced.

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeHttpUrl(raw: unknown): string {
  try {
    const u = new URL(String(raw ?? '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export function formatTs(sec: unknown): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export interface ReaderCue {
  start?: number;
  end?: number;
  ko?: string;
  en?: string;
}

export interface ReaderChapter {
  no?: number | string;
  start?: number;
  title?: string;
}

export interface ReaderDocInput {
  title?: string;
  attribution?: string;
  cues?: ReaderCue[];
  chapters?: ReaderChapter[];
}

export function renderStudyDocMarkup(doc: ReaderDocInput = {}): string {
  const title = escapeHtml(doc.title || 'subdrop');
  const attr = escapeHtml(doc.attribution || '');
  const chapters = Array.isArray(doc.chapters) ? doc.chapters : [];
  const cues = Array.isArray(doc.cues) ? doc.cues : [];

  const chHtml = chapters.length
    ? `<nav class="chs">${chapters
        .map(
          (ch) =>
            `<button type="button" data-s="${Number(ch.start) || 0}" data-no="${escapeHtml(ch.no)}">` +
            `<span class="ts">${formatTs(ch.start)}</span>` +
            `<span>${escapeHtml(ch.title)}</span></button>`
        )
        .join('')}</nav>`
    : '';

  const cuesHtml = cues
    .map(
      (c) =>
        `<div class="cue" data-s="${Number(c.start) || 0}">` +
        `<button type="button" class="ts" data-s="${Number(c.start) || 0}">${formatTs(c.start)}</button>` +
        `<div class="txt">` +
        (c.ko ? `<div class="ko">${escapeHtml(c.ko)}</div>` : '') +
        (c.en ? `<div class="en">${escapeHtml(c.en)}</div>` : '') +
        `</div></div>`
    )
    .join('');

  return `<article class="sr-root">
    <header class="sr-head"><h2>${title}</h2>${attr ? `<p>${attr}</p>` : ''}</header>
    ${chHtml}
    <div class="sr-cues">${cuesHtml}</div>
  </article>`;
}

const BaseEl = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;

export class SubdropReaderElement extends (BaseEl as typeof HTMLElement) {
  private _doc: ReaderDocInput = {};

  static get observedAttributes() {
    return ['src'];
  }

  get doc() {
    return this._doc;
  }

  set doc(val: ReaderDocInput) {
    this._doc = val && typeof val === 'object' ? val : {};
    this._render();
  }

  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this._render();
    const src = this.getAttribute('src');
    if (src) void this._loadSrc(src);
  }

  attributeChangedCallback(name: string, _old: string | null, next: string | null) {
    if (name === 'src' && next && this.isConnected) void this._loadSrc(next);
  }

  private async _loadSrc(rawUrl: string) {
    const safe = safeHttpUrl(rawUrl) || (rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '');
    if (!safe) return;
    try {
      const res = await fetch(safe);
      if (!res.ok) return;
      this._doc = (await res.json()) as ReaderDocInput;
      this._render();
    } catch {
      // leave empty gracefully
    }
  }

  private _render() {
    if (!this.shadowRoot) return;
    const style = `<style>
      :host{display:block;font-family:-apple-system,BlinkMacSystemFont,sans-serif;color:#16151A;background:#FBFAF7;border:1px solid #ECE8E0;border-radius:14px;padding:18px}
      h2{margin:0 0 4px;font-size:20px}.sr-head p{margin:0 0 14px;font-size:12px;color:#6E6A62}
      .chs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
      .chs button{border:1px solid #ECE8E0;background:#fff;border-radius:99px;padding:4px 10px;font-size:12px;cursor:pointer}
      .cue{display:grid;grid-template-columns:52px 1fr;gap:8px;padding:8px 0;border-top:1px solid #ECE8E0}
      .ts{background:none;border:0;color:#6E6A62;font-family:monospace;font-size:11.5px;text-align:left;cursor:pointer;padding:2px 0}
      .ko{font-size:15px;line-height:1.6}.en{font-size:13px;color:#6E6A62;margin-top:2px;line-height:1.5}
    </style>`;
    this.shadowRoot.innerHTML = style + renderStudyDocMarkup(this._doc);
    this.shadowRoot.querySelectorAll('[data-s]').forEach((el) => {
      el.addEventListener('click', () => {
        const sec = Number((el as HTMLElement).dataset.s) || 0;
        this.dispatchEvent(new CustomEvent('subdrop-seek', { detail: { seconds: sec }, bubbles: true, composed: true }));
      });
    });
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('subdrop-reader')) {
  customElements.define('subdrop-reader', SubdropReaderElement);
}
