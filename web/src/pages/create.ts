// The sender's page: compose, encrypt in the browser, upload, then share the link.

import QRCode from 'qrcode';
import { api, ApiError, type Created, type PublicConfig } from '../api';
import {
  LINK_SECRET_BYTES,
  SALT_BYTES,
  deriveKeys,
  randomBytes,
  sealBlob,
  sealJson,
  sha256,
  toBase64Url,
} from '../crypto';
import { copyText, h, icon, sleep } from '../dom';
import { createGift } from '../gift';
import { formatBytes, formatDay, formatMoment, preferredLang, setLang, t, type Lang } from '../i18n';
import { forgetCount, store } from '../store';
import { footer, header, mount, rememberBox, rememberFailedNote } from '../ui';

const MAX_MESSAGE = 5000;
const MAX_NAME = 40;
const MAX_HINT = 120;

interface Form {
  to: string;
  from: string;
  message: string;
  files: File[];
  when: 'now' | 'at';
  date: string;
  time: string;
  password: string;
  hint: string;
  recipientLang: Lang;
  remember: boolean;
}

interface Result {
  created: Created;
  giftLink: string;
  deleteLink: string;
  unlockAt: string | null;
  hasPassword: boolean;
  to: string;
  from: string;
  rememberFailed: boolean;
}

type Step =
  | { kind: 'form'; error?: string }
  | { kind: 'packing'; locked: boolean; progress: number }
  | { kind: 'done' }
  | { kind: 'preview' };

let config: PublicConfig = { abuseContact: '', controllerName: '', maxFiles: 5, maxTotalBytes: 25 * 1024 * 1024, maxUnlockDays: 60, giftTtlDays: 90, maxUnwraps: 10, serverTime: '' };
let step: Step = { kind: 'form' };
let result: Result | null = null;

const form: Form = {
  to: '',
  from: '',
  message: '',
  files: [],
  when: 'now',
  date: '',
  time: '18:00',
  password: '',
  hint: '',
  recipientLang: preferredLang(),
  remember: false,
};

function go(next: Step): void {
  step = next;
  redraw();
}

function christmasEve(): Date | null {
  const now = new Date();
  const eve = new Date(now.getFullYear(), 11, 24, 18, 0);
  const latest = Date.now() + config.maxUnlockDays * 86400000;
  return eve.getTime() > now.getTime() && eve.getTime() <= latest ? eve : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function unlockMoment(): Date | null {
  if (form.when === 'now' || !form.date || !form.time) return null;
  return new Date(`${form.date}T${form.time}`);
}

function totalBytes(): number {
  return form.files.reduce((n, f) => n + f.size, 0);
}

function validate(): string | null {
  if (!form.message.trim() && form.files.length === 0) return t('needContent');
  if (form.files.length > config.maxFiles) return t('tooManyFiles', { n: config.maxFiles });
  if (totalBytes() > config.maxTotalBytes) return t('tooLarge', { max: formatBytes(config.maxTotalBytes) });
  if (form.when === 'at') {
    const at = unlockMoment();
    if (!at || Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) return t('unlockPast');
    if (at.getTime() > Date.now() + config.maxUnlockDays * 86400000) return t('unlockTooLate', { days: config.maxUnlockDays });
  }
  return null;
}

// ------------------------------------------------------------------ submit

async function submit(): Promise<void> {
  const problem = validate();
  if (problem) return go({ kind: 'form', error: problem });
  go({ kind: 'packing', locked: false, progress: 0 });

  const secret = randomBytes(LINK_SECRET_BYTES);
  const salt = randomBytes(SALT_BYTES);
  const since = forgetCount();
  const password = form.password || undefined;
  const keys = await deriveKeys(secret, salt, password);
  const unlockAt = unlockMoment();

  const envelope = await sealJson(keys.envelopeKey, 'envelope', {
    to: form.to.trim() || undefined,
    from: form.from.trim() || undefined,
    hint: password ? form.hint.trim() || undefined : undefined,
    lang: form.recipientLang,
    theme: 'christmas',
  });
  const manifest = await sealJson(keys.contentKey, 'manifest', {
    message: form.message,
    files: form.files.map((f) => ({ name: f.name, type: f.type, size: f.size })),
  });
  const sealedFiles = [];
  for (const [index, file] of form.files.entries()) {
    sealedFiles.push(await sealBlob(keys.contentKey, `file-${index}`, new Uint8Array(await file.arrayBuffer())));
  }

  const body = new FormData();
  body.append(
    'meta',
    JSON.stringify({
      v: 1,
      unlockAt: unlockAt ? unlockAt.toISOString() : null,
      hasPassword: Boolean(password),
      salt: toBase64Url(salt),
      proofHash: toBase64Url(await sha256(keys.unwrapProof)),
    }),
  );
  // Real file names live only inside the encrypted manifest.
  body.append('envelope', new Blob([envelope]), 'envelope.bin');
  body.append('manifest', new Blob([manifest]), 'manifest.bin');
  sealedFiles.forEach((data, index) => body.append('files', new Blob([data]), `file-${index}.bin`));

  go({ kind: 'packing', locked: true, progress: 0 });
  let created: Created;
  try {
    created = await api.create(body, (fraction) => {
      if (step.kind === 'packing') {
        step.progress = fraction;
        const bar = document.querySelector<HTMLElement>('[data-progress]');
        const label = document.querySelector<HTMLElement>('[data-progress-label]');
        if (bar) bar.style.width = `${Math.round(fraction * 100)}%`;
        if (label) label.textContent = `${Math.round(fraction * 100)} %`;
      }
    });
  } catch (error) {
    const code = error instanceof ApiError ? error.code : '';
    const message =
      code === 'rate_limited'
        ? t('createRateLimited')
        : code === 'daily_cap'
          ? t('dailyCap')
          : code === 'storage_full'
            ? t('storageFull')
            : code === 'too_large' || code === 'too_many_files'
              ? t('tooLarge', { max: formatBytes(config.maxTotalBytes) })
              : t('genericError');
    return go({ kind: 'form', error: message });
  }

  const secretText = toBase64Url(secret);
  const giftLink = `${location.origin}/g/${created.giftId}#${secretText}`;
  const deleteLink = `${location.origin}/g/${created.giftId}/delete#${secretText}.${created.deleteToken}`;
  let rememberFailed = false;
  if (form.remember) {
    rememberFailed = !(await store.remember(
      {
        giftId: created.giftId,
        role: 'owner',
        deleteToken: created.deleteToken,
        contentKey: keys.contentKey,
        giftLink,
        deleteLink,
        hasPassword: Boolean(password),
        createdAt: new Date().toISOString(),
        expiresAt: created.expiresAt,
      },
      since,
    ));
  }
  result = {
    created,
    giftLink,
    deleteLink,
    unlockAt: unlockAt ? unlockAt.toISOString() : null,
    hasPassword: Boolean(password),
    to: form.to.trim(),
    from: form.from.trim(),
    rememberFailed,
  };
  await sleep(300);
  go({ kind: 'done' });
}

// ------------------------------------------------------------------ form view

function seg<T extends string>(label: string, options: [T, string][], value: T, onChange: (v: T) => void): HTMLElement {
  const group = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  for (const [key, text] of options) {
    group.append(
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': key === value ? 'true' : 'false',
          onclick: () => onChange(key),
        },
        text,
      ),
    );
  }
  return group;
}

function formView(): HTMLElement {
  const error = step.kind === 'form' ? step.error : undefined;

  const textInput = (id: string, key: 'to' | 'from' | 'hint' | 'password', placeholder: string, max: number, type = 'text') => {
    const input = h('input', { id, class: 'input', type, placeholder, maxlength: max, autocomplete: 'off', value: form[key] });
    input.addEventListener('input', () => {
      form[key] = input.value;
    });
    return input;
  };

  // Files
  const fileInput = h('input', { type: 'file', multiple: true, class: 'visually-hidden', id: 'gift-files', tabindex: -1 });
  const list = h('ul', { class: 'file-list' });
  const capacity = h('span', { class: 'small muted' });
  const drawFiles = () => {
    list.replaceChildren(
      ...form.files.map((file, index) =>
        h(
          'li',
          { class: 'file-row' },
          icon(file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'music' : 'doc', 22),
          h('div', { class: 'grow' }, h('span', { class: 'name' }, file.name), h('span', { class: 'size' }, formatBytes(file.size))),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-btn',
              'aria-label': t('remove', { name: file.name }),
              onclick: () => {
                form.files.splice(index, 1);
                drawFiles();
              },
            },
            icon('close', 18),
          ),
        ),
      ),
    );
    capacity.textContent = t('capacity', {
      used: formatBytes(totalBytes()),
      max: formatBytes(config.maxTotalBytes),
      n: config.maxFiles,
    });
  };
  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    form.files.push(...Array.from(incoming));
    drawFiles();
  };
  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files);
    fileInput.value = '';
  });
  const dropzone = h(
    'div',
    { class: 'dropzone' },
    icon('upload', 28),
    h('button', { type: 'button', class: 'btn-outline small-btn', onclick: () => fileInput.click() }, t('addFiles')),
    h('span', { class: 'small muted' }, t('filesHint')),
  );
  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.classList.add('over');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.classList.remove('over');
    addFiles(event.dataTransfer?.files ?? null);
  });
  drawFiles();

  // When
  const whenBox = h('div', { class: 'field' });
  const drawWhen = () => {
    const eve = christmasEve();
    const parts: HTMLElement[] = [
      seg(t('when'), [['now', t('now')], ['at', t('atTime')]], form.when, (value) => {
        form.when = value;
        if (value === 'at' && !form.date) {
          const preset = christmasEve();
          const tomorrow = new Date(Date.now() + 86400000);
          form.date = isoDate(preset ?? tomorrow);
          form.time = preset ? '18:00' : form.time;
        }
        drawWhen();
      }),
    ];
    if (form.when === 'at') {
      if (eve) {
        const active = form.date === isoDate(eve) && form.time === '18:00';
        parts.push(
          h(
            'button',
            {
              type: 'button',
              class: 'chip',
              'aria-pressed': active ? 'true' : 'false',
              onclick: () => {
                form.date = isoDate(eve);
                form.time = '18:00';
                drawWhen();
              },
            },
            t('christmasPreset'),
          ),
        );
      }
      const date = h('input', { id: 'gift-date', class: 'input', type: 'date', value: form.date, min: isoDate(new Date()) });
      const time = h('input', { id: 'gift-time', class: 'input', type: 'time', value: form.time });
      date.addEventListener('input', () => {
        form.date = date.value;
      });
      time.addEventListener('input', () => {
        form.time = time.value;
      });
      date.addEventListener('change', drawWhen);
      time.addEventListener('change', drawWhen);
      parts.push(
        h(
          'div',
          { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', { for: 'gift-date', class: 'muted' }, t('date')), date),
          h('div', { class: 'field' }, h('label', { for: 'gift-time', class: 'muted' }, t('time')), time),
        ),
      );
    }
    whenBox.replaceChildren(h('span', { class: 'label' }, t('when')), ...parts);
  };
  drawWhen();

  const message = h('textarea', {
    id: 'gift-message',
    class: 'input',
    rows: 5,
    maxlength: MAX_MESSAGE,
    placeholder: t('messagePlaceholder'),
  });
  message.value = form.message;
  const counter = h('span', { class: 'small muted' });
  const count = () => {
    counter.textContent = `${form.message.length} / ${new Intl.NumberFormat().format(MAX_MESSAGE)}`;
  };
  message.addEventListener('input', () => {
    form.message = message.value;
    count();
  });
  count();

  const langBox = h('div', { class: 'field' });
  const drawLang = () =>
    langBox.replaceChildren(
      h('span', { class: 'label' }, t('recipientLang')),
      seg(t('recipientLang'), [['cs', 'Čeština'], ['en', 'English']], form.recipientLang, (value) => {
        form.recipientLang = value;
        drawLang();
      }),
    );
  drawLang();

  const optional = h('span', { class: 'opt' }, ` ${t('optional')}`);
  return h(
    'main',
    { class: 'page' },
    header(() => redraw()),
    h('div', { class: 'field' }, h('h1', {}, t('createTitle')), h('p', { class: 'lead' }, t('createLead'))),
    h(
      'form',
      {
        class: 'field form-stack',
        novalidate: true,
        onsubmit: (event: Event) => {
          event.preventDefault();
          submit().catch(() => go({ kind: 'form', error: t('genericError') }));
        },
      },
      h(
        'section',
        { class: 'field' },
        h(
          'div',
          { class: 'grid-2' },
          h('div', { class: 'field' }, h('label', { for: 'gift-to' }, t('to')), textInput('gift-to', 'to', t('toPlaceholder'), MAX_NAME)),
          h('div', { class: 'field' }, h('label', { for: 'gift-from' }, t('fromLabel')), textInput('gift-from', 'from', t('fromPlaceholder'), MAX_NAME)),
        ),
        h('p', { class: 'small muted' }, t('tagNote')),
      ),
      h('section', { class: 'field' }, h('label', { for: 'gift-message' }, t('message')), message, counter),
      h('section', { class: 'field' }, h('span', { class: 'label' }, t('files')), fileInput, dropzone, list, capacity),
      whenBox,
      h(
        'section',
        { class: 'field' },
        h('label', { for: 'gift-password' }, t('password'), optional),
        textInput('gift-password', 'password', t('passwordPlaceholder'), 200, 'password'),
        h('label', { for: 'gift-hint' }, t('hint'), optional.cloneNode(true)),
        textInput('gift-hint', 'hint', t('hintPlaceholder'), MAX_HINT),
      ),
      langBox,
      error ? h('p', { class: 'error-text', role: 'alert' }, error) : null,
      rememberBox(form.remember, t('rememberOwn'), (checked) => {
        form.remember = checked;
      }),
      h('button', { type: 'submit', class: 'btn' }, t('wrap')),
    ),
    footer(),
  );
}

// ------------------------------------------------------------------ packing, done, preview

function packingView(): HTMLElement {
  const packing = step.kind === 'packing' ? step : { locked: false, progress: 0 };
  const percent = Math.round(packing.progress * 100);
  return h(
    'main',
    { class: 'page center', 'aria-busy': 'true' },
    h('div', { class: 'header' }, h('span', { class: 'wordmark' }, t('brand'))),
    createGift({ state: 'wrapped', width: 240, label: t('giftWrapped') }).element,
    h('h1', {}, t('packing')),
    h(
      'div',
      { class: 'card' },
      h('div', { class: 'row small' }, icon(packing.locked ? 'check' : 'spinner', 22, packing.locked ? 'gold' : ''), t('locking')),
      packing.locked
        ? h(
            'div',
            { class: 'field' },
            h('div', { class: 'row small' }, icon('spinner', 22), h('span', { class: 'grow' }, t('sending')), h('span', { 'data-progress-label': true }, `${percent} %`)),
            h(
              'div',
              { class: 'progress', role: 'progressbar', 'aria-label': t('sending') },
              h('span', { 'data-progress': true }),
            ),
          )
        : null,
    ),
    h('p', { class: 'small' }, t('keepOpen')),
    footer(),
  );
}

function doneView(): HTMLElement {
  if (!result) return formView();
  const r = result;
  const copyButton = h('button', { type: 'button', class: 'btn' }, t('copyLink'));
  copyButton.addEventListener('click', async () => {
    if (await copyText(r.giftLink)) copyButton.textContent = t('copied');
  });
  const share =
    typeof navigator.share === 'function'
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn-outline',
            onclick: () => {
              navigator.share({ url: r.giftLink, title: t('brand') }).catch(() => undefined);
            },
          },
          t('share'),
        )
      : null;
  const copyDelete = h('button', { type: 'button', class: 'btn-outline' }, t('copyDeleteLink'));
  copyDelete.addEventListener('click', async () => {
    if (await copyText(r.deleteLink)) copyDelete.textContent = t('copied');
  });

  const qrCanvas = h('canvas', { class: 'qr', role: 'img', 'aria-label': t('qrAlt') });
  QRCode.toCanvas(qrCanvas, r.giftLink, { errorCorrectionLevel: 'M', margin: 2, width: 704 })
    .then(() => {
      // Drawn at 4x for a crisp print; shown at 176 px.
      qrCanvas.style.width = '176px';
      qrCanvas.style.height = '176px';
    })
    .catch(() => qrCanvas.remove());
  const qrDownload = h('button', { type: 'button', class: 'btn-outline' }, t('qrDownload'));
  qrDownload.addEventListener('click', () => {
    qrCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: 'darecky-qr.png' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  });

  return h(
    'main',
    { class: 'page center' },
    header(() => redraw()),
    createGift({
      state: 'wrapped',
      width: 200,
      toLine: r.to ? t('tagTo', { name: r.to }) : undefined,
      fromLine: r.from ? t('tagFrom', { name: r.from }) : undefined,
      label: t('giftWrapped'),
    }).element,
    h('h1', {}, t('createdTitle')),
    h('p', { class: 'lead' }, r.unlockAt ? t('createdLeadAt', { date: formatMoment(r.unlockAt) }) : t('createdLeadNow')),
    r.rememberFailed ? rememberFailedNote(t('rememberOwnFailed')) : null,
    h(
      'section',
      { class: 'card', 'aria-label': t('giftLink') },
      h('span', { class: 'label' }, t('giftLink')),
      h('div', { class: 'mono' }, r.giftLink),
      copyButton,
      h('div', { class: share ? 'grid-2' : 'field' }, share, h('button', { type: 'button', class: 'btn-outline', onclick: () => go({ kind: 'preview' }) }, t('playUnwrap'))),
    ),
    r.hasPassword ? h('div', { class: 'note', role: 'note' }, icon('key', 20), h('span', {}, t('rememberPassword'))) : null,
    h('section', { class: 'card center', 'aria-label': t('qrTitle') }, h('span', { class: 'label' }, t('qrTitle')), qrCanvas, h('p', { class: 'small' }, t('qrHint')), qrDownload),
    h('section', { class: 'card plain', 'aria-label': t('deleteLinkTitle') }, h('span', { class: 'label' }, t('deleteLinkTitle')), h('p', { class: 'small' }, t('deleteLinkBody')), copyDelete),
    h('p', { class: 'small muted' }, t('lastsUntil', { date: formatDay(r.created.expiresAt) })),
    footer(),
  );
}

function previewView(): HTMLElement {
  const gift = createGift({
    state: 'wrapped',
    width: 340,
    toLine: result?.to ? t('tagTo', { name: result.to }) : undefined,
    fromLine: result?.from ? t('tagFrom', { name: result.from }) : undefined,
    label: t('giftWrapped'),
  });
  const stage = h('button', { type: 'button', class: 'gift-stage', 'aria-label': t('skip') }, gift.element);
  requestAnimationFrame(() => {
    gift
      .play(stage)
      .then(() => sleep(900))
      .then(() => go({ kind: 'done' }));
  });
  return h('main', { class: 'page center' }, h('div', { class: 'header' }, h('span', { class: 'wordmark' }, t('brand'))), stage);
}

function render(): HTMLElement {
  switch (step.kind) {
    case 'form':
      return formView();
    case 'packing':
      return packingView();
    case 'done':
      return doneView();
    case 'preview':
      return previewView();
  }
}

setLang(preferredLang(), false);
form.recipientLang = preferredLang();
const redraw = mount(render);
api
  .config()
  .then((loaded) => {
    config = loaded;
    if (step.kind === 'form') redraw();
  })
  .catch(() => undefined);
