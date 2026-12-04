// File cards for the revealed gift: preview by sniffed type, plus a download button.
// Blob URLs are always created with a safe type; nothing from a gift is ever navigated to.

import { type Bytes } from './crypto';
import { h, icon, sanitizeFileName } from './dom';
import { formatBytes, t } from './i18n';
import { sniff } from './sniff';

export interface GiftFile {
  name: string;
  size: number;
  data: Bytes;
}

const urls: string[] = [];

function blobUrl(data: Bytes, type: string): string {
  const url = URL.createObjectURL(new Blob([data], { type }));
  urls.push(url);
  return url;
}

export function revokeAll(): void {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
}

async function pdfPreview(data: Bytes, container: HTMLElement): Promise<void> {
  const [{ getDocument, GlobalWorkerOptions }, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  GlobalWorkerOptions.workerSrc = worker.default;
  // Copy: PDF.js takes ownership of the buffer it is given.
  const pdf = await getDocument({ data: data.slice(), enableXfa: false }).promise;
  const canvas = h('canvas', { 'aria-label': t('pdfPreview'), role: 'img' });
  const label = h('span', {});
  const prev = h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('prevPage') }, icon('back', 20));
  const next = h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('nextPage') }, icon('next', 20));
  let pageNo = 1;
  let rendering: Promise<void> = Promise.resolve();

  const draw = async () => {
    const page = await pdf.getPage(pageNo);
    const base = page.getViewport({ scale: 1 });
    const cssWidth = Math.min(container.clientWidth - 32 || 300, 520);
    const ratio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: (cssWidth / base.width) * ratio });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
    await page.render({ canvas, viewport }).promise;
    label.textContent = t('pageOf', { i: pageNo, n: pdf.numPages });
    prev.disabled = pageNo <= 1;
    next.disabled = pageNo >= pdf.numPages;
  };
  const go = (delta: number) => {
    pageNo = Math.min(pdf.numPages, Math.max(1, pageNo + delta));
    rendering = rendering.then(draw);
  };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  container.replaceChildren(canvas, pdf.numPages > 1 ? h('div', { class: 'pager' }, prev, label, next) : label);
  rendering = draw();
  await rendering;
}

export function fileCard(file: GiftFile): HTMLElement {
  const kind = sniff(file.data.subarray(0, 64));
  const name = sanitizeFileName(file.name);
  const download = h(
    'a',
    {
      class: 'btn-outline small-btn',
      href: blobUrl(file.data, 'application/octet-stream'),
      download: name,
    },
    t('download'),
  );
  let preview: HTMLElement | null = null;
  let kindLabel = t('kindFile');
  let glyph = icon('file', 24);

  if (kind.kind === 'image') {
    kindLabel = t('kindImage');
    glyph = icon('image', 24);
    preview = h('div', { class: 'preview' }, h('img', { src: blobUrl(file.data, kind.mime), alt: name }));
  } else if (kind.kind === 'audio') {
    kindLabel = t('kindAudio');
    glyph = icon('music', 24);
    preview = h('div', { class: 'preview' }, h('audio', { controls: true, preload: 'metadata', src: blobUrl(file.data, kind.mime) }));
  } else if (kind.kind === 'pdf') {
    kindLabel = t('kindPdf');
    glyph = icon('doc', 24);
    preview = h('div', { class: 'preview' });
    const target = preview;
    // A PDF that PDF.js can't read still gets its download button; the preview just goes away.
    requestAnimationFrame(() => {
      pdfPreview(file.data, target).catch(() => target.remove());
    });
  }

  return h(
    'article',
    { class: 'file-card' },
    preview,
    h(
      'div',
      { class: 'file-meta' },
      glyph,
      h('div', { class: 'grow' }, h('span', { class: 'name' }, name), h('span', { class: 'kind' }, `${kindLabel} · ${formatBytes(file.size)}`)),
      download,
    ),
  );
}
