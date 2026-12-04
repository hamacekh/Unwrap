// Tiny DOM builder. Text always becomes text nodes, so nothing from a gift can inject markup.

type Child = Node | string | number | null | undefined | false;
type AttrValue = string | number | boolean | null | undefined | EventListener;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, AttrValue> = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'class') {
      el.className = String(value);
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(value));
    }
  }
  append(el, ...children);
  return el;
}

export function append(parent: Node, ...children: (Child | Child[])[]): void {
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    parent.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
}

export function replace(parent: Element, ...children: (Child | Child[])[]): void {
  parent.replaceChildren();
  append(parent, ...children);
}

const ICONS = {
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11 V7 a4 4 0 0 1 8 0 V11"/>',
  back: '<path d="M15 6 L9 12 L15 18"/>',
  next: '<path d="M9 6 L15 12 L9 18"/>',
  close: '<path d="M6 6 L18 18 M18 6 L6 18"/>',
  upload: '<path d="M12 16 V4"/><path d="M7 9 L12 4 L17 9"/><path d="M4 16 V19 a1 1 0 0 0 1 1 H19 a1 1 0 0 0 1 -1 V16"/>',
  file: '<path d="M14 3 H7 a2 2 0 0 0 -2 2 V19 a2 2 0 0 0 2 2 H17 a2 2 0 0 0 2 -2 V8 Z"/><path d="M14 3 V8 H19"/>',
  doc: '<path d="M14 3 H7 a2 2 0 0 0 -2 2 V19 a2 2 0 0 0 2 2 H17 a2 2 0 0 0 2 -2 V8 Z"/><path d="M14 3 V8 H19"/><path d="M9 13 H15 M9 17 H13"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16 L15 11 L6 20"/>',
  music: '<path d="M9 18 V5 L20 3 V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7 V12 L15 14"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5 V13"/><path d="M12 16.5 V16.6"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5 L11 15.5 L16 9.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12 L20 3 M17 6 L19 8 M15 8 L17 10"/>',
  eye: '<path d="M2 12 C 5 6, 19 6, 22 12 C 19 18, 5 18, 2 12 Z"/><circle cx="12" cy="12" r="3"/>',
  spinner: '<circle cx="12" cy="12" r="9" opacity="0.3"/><path d="M12 3 a9 9 0 0 1 9 9"/>',
  laptop: '<rect x="4" y="4" width="16" height="11" rx="1.5"/><path d="M2 19 H22 L20.5 15 H3.5 Z"/>',
  server: '<rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/><path d="M8 6.5 H8.01 M8 17.5 H8.01"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18 H13"/>',
  clip: '<path d="M21 11 L12 20 A5 5 0 0 1 5 13 L14 4 A3.5 3.5 0 0 1 19 9 L10 18 A2 2 0 0 1 7 15 L15 7"/>',
  calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10 H20 M8 3 V7 M16 3 V7"/>',
  shield: '<path d="M12 3 L20 6 V12 C20 16.5 16.5 19.5 12 21 C7.5 19.5 4 16.5 4 12 V6 Z"/><path d="M9 12 L11 14 L15 10"/>',
  brokenLink:
    '<path d="M52 40 L62 30 a14 14 0 0 1 20 20 L72 60"/><path d="M48 60 L38 70 a14 14 0 0 0 20 20 L68 80"/><path class="accent" d="M44 34 L40 26 M34 44 L26 40 M76 86 L80 94 M86 76 L94 80"/>',
  emptyBox:
    '<path d="M24 62 H96 V98 a4 4 0 0 1 -4 4 H28 a4 4 0 0 1 -4 -4 Z"/><path d="M30 40 L88 28 L92 46 L34 58 Z" stroke-dasharray="6 6"/><path class="accent" d="M50 80 H70"/>',
} as const;

export type IconName = keyof typeof ICONS;

/** Our own static icon markup; never used with anything that came from a gift. */
export function icon(name: IconName, size = 20, extraClass = ''): SVGSVGElement {
  const big = name === 'brokenLink' || name === 'emptyBox';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', big ? '0 0 120 120' : '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `icon ${extraClass}`.trim());
  svg.innerHTML = ICONS[name];
  return svg;
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return cleaned || 'soubor';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
