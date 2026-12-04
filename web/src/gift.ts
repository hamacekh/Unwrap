// The wrapped-gift illustration from the design, with the four stages as CSS states.
// The markup is our own; the names on the tag are set with textContent.

import { sleep } from './dom';

export type GiftState = 'wrapped' | 'untied' | 'lifting' | 'open';

const TWINE = (d: string) =>
  `<path d="${d}" class="twine-red"/><path d="${d}" class="twine-white"/>`;

const MARKUP = `
<defs>
  <pattern id="rz-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="2" class="icing"/></pattern>
  <radialGradient id="rz-glow"><stop offset="0%" stop-color="#FFD27A" stop-opacity="0.9"/><stop offset="100%" stop-color="#FFD27A" stop-opacity="0"/></radialGradient>
</defs>
<ellipse class="glow" cx="140" cy="132" rx="150" ry="112" fill="url(#rz-glow)"/>
<g class="rays"><line x1="140" y1="150" x2="140" y2="46" opacity=".55"/><line x1="124" y1="152" x2="92" y2="66" opacity=".4"/><line x1="156" y1="152" x2="190" y2="66" opacity=".4"/><line x1="110" y1="156" x2="58" y2="100" opacity=".3"/><line x1="170" y1="156" x2="222" y2="100" opacity=".3"/></g>
<g class="sparks"><path d="M96 84 L98 90 L104 92 L98 94 L96 100 L94 94 L88 92 L94 90 Z"/><path d="M186 58 L188 64 L194 66 L188 68 L186 74 L184 68 L178 66 L184 64 Z"/><path d="M150 98 L151.5 102.5 L156 104 L151.5 105.5 L150 110 L148.5 105.5 L144 104 L148.5 102.5 Z"/><path d="M118 52 L119.5 56.5 L124 58 L119.5 59.5 L118 64 L116.5 59.5 L112 58 L116.5 56.5 Z"/><path d="M214 112 L215.5 116.5 L220 118 L215.5 119.5 L214 124 L212.5 119.5 L208 118 L212.5 116.5 Z"/></g>
<ellipse cx="150" cy="290" rx="122" ry="9" class="shadow"/>
<rect x="50" y="160" width="180" height="120" rx="5" class="wrap-paper"/>
<rect x="50" y="160" width="180" height="120" rx="5" fill="url(#rz-dots)"/>
<rect x="192" y="160" width="38" height="120" class="shade" opacity=".08"/>
<rect x="50" y="168" width="180" height="10" class="shade underlid"/>
<rect x="54" y="160" width="172" height="16" rx="2" class="shade interior"/>
<g class="twine">${TWINE('M140 168 V280')}${TWINE('M50 222 H230')}</g>
<g class="lid">
  <rect x="40" y="128" width="200" height="40" rx="5" class="wrap-paper"/>
  <rect x="40" y="128" width="200" height="40" rx="5" fill="url(#rz-dots)"/>
  <rect x="205" y="128" width="35" height="40" class="shade" opacity=".08"/>
  <rect x="40" y="160" width="200" height="8" class="shade" opacity=".22"/>
  <g class="twine">${TWINE('M140 128 V168')}</g>
</g>
<g class="bow">${TWINE('M140 128 C 120 96, 88 100, 98 120 C 104 132, 126 132, 140 128')}${TWINE(
  'M140 128 C 160 96, 192 100, 182 120 C 176 132, 154 132, 140 128',
)}<path d="M140 128 C 130 142, 122 152, 114 164" class="twine-red"/><path d="M140 128 C 150 142, 160 152, 168 162" class="twine-red"/><circle cx="140" cy="128" r="6" class="knot"/></g>
<g class="loose">${TWINE('M140 130 C 118 136, 102 152, 98 180')}${TWINE('M140 130 C 162 136, 178 154, 184 184')}<path d="M140 130 C 126 120, 116 126, 122 140" class="twine-red"/></g>
<g class="tag">
  <path d="M140 128 C 190 136, 222 168, 230 198" class="tag-string"/>
  <g transform="translate(222 196) rotate(8)">
    <path d="M0 12 L12 0 H100 Q106 0 106 6 V62 Q106 68 100 68 H12 L0 56 Z" class="tag-card"/>
    <circle cx="14" cy="34" r="3.5" class="tag-hole"/>
    <text x="26" y="30" class="tag-to"></text>
    <text x="26" y="50" class="tag-from"></text>
  </g>
</g>`;

export interface Gift {
  element: SVGSVGElement;
  set(state: GiftState): void;
  /** Plays wrapped → open. Resolves early if the user taps to skip. */
  play(skipTarget?: HTMLElement): Promise<void>;
}

function shorten(line: string): string {
  return line.length > 15 ? `${line.slice(0, 14)}…` : line;
}

export function createGift(options: {
  toLine?: string;
  fromLine?: string;
  state?: GiftState;
  width?: number;
  label: string;
}): Gift {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 340 330');
  svg.setAttribute('class', 'gift');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', options.label);
  if (options.width) svg.style.width = `${options.width}px`;
  svg.innerHTML = MARKUP;
  const to = svg.querySelector('.tag-to');
  const from = svg.querySelector('.tag-from');
  const tag = svg.querySelector<SVGGElement>('.tag');
  if (to) to.textContent = options.toLine ? shorten(options.toLine) : '';
  if (from) from.textContent = options.fromLine ? shorten(options.fromLine) : '';
  if (tag && !options.toLine && !options.fromLine) tag.style.display = 'none';

  const set = (state: GiftState) => svg.setAttribute('data-state', state);
  set(options.state ?? 'wrapped');

  async function play(skipTarget?: HTMLElement): Promise<void> {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      set('open');
      await sleep(250);
      return;
    }
    let skipped = false;
    const skip = () => {
      skipped = true;
    };
    skipTarget?.addEventListener('click', skip, { once: true });
    const steps: [GiftState, number][] = [
      ['untied', 650],
      ['lifting', 700],
      ['open', 850],
    ];
    for (const [state, ms] of steps) {
      if (skipped) break;
      set(state);
      const until = performance.now() + ms;
      while (!skipped && performance.now() < until) await sleep(50);
    }
    set('open');
    skipTarget?.removeEventListener('click', skip);
  }

  return { element: svg, set, play };
}
