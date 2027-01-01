// The recipient's page: /g/<giftId>#<linkSecret>. Implements the open-page state machine from the spec.

import { api, isGoneError, ApiError, type GiftInfo } from '../api';
import {
  type Bytes,
  DecryptError,
  LINK_SECRET_BYTES,
  deriveKeys,
  fromBase64Url,
  openBlob,
  openJson,
  toBase64Url,
} from '../crypto';
import { copyText, h, icon } from '../dom';
import { createGift, type Gift } from '../gift';
import {
  countdownUnits,
  filesCount,
  formatDay,
  formatMoment,
  nearLimit,
  preferredLang,
  setLang,
  t,
  type Lang,
} from '../i18n';
import { fileCard, type GiftFile } from '../preview';
import { forgetCount, store, tabTokens, type OwnerRecord } from '../store';
import { footer, header, mount, rememberBox, rememberFailedNote } from '../ui';
import { linkify } from '../linkify';

interface Envelope {
  to?: string;
  from?: string;
  hint?: string;
  lang?: Lang;
}

interface Manifest {
  message?: string;
  files: { name: string; type?: string; size: number }[];
}

interface Content {
  manifest: Manifest;
  files: GiftFile[];
  failed: number;
}

type View =
  | { kind: 'loading' }
  | { kind: 'incomplete' }
  | { kind: 'gone' }
  | { kind: 'broken' }
  | { kind: 'limit'; max: number }
  | { kind: 'locked' }
  | { kind: 'ready'; error?: string; busy?: boolean; reload?: boolean }
  | { kind: 'password'; wrong?: boolean; error?: string; busy?: boolean }
  | { kind: 'unwrapping'; preview?: boolean }
  | { kind: 'revealed'; fresh: boolean }
  | { kind: 'owner' };

const NEAR_LIMIT_FROM = 6;

let view: View = { kind: 'loading' };
let giftId = '';
let secret: Bytes = new Uint8Array(0);
let info: GiftInfo | null = null;
let envelope: Envelope = {};
let content: Content | null = null;
let owner: OwnerRecord | null = null;
let remember = false;
let rememberFailed = false;
let serverOffset = 0;
let countdownTimer: number | undefined;
let unwrapDone: Promise<void> | null = null;

const serverNow = () => Date.now() + serverOffset;

function go(next: View): void {
  view = next;
  redraw();
}

// ------------------------------------------------------------------ helpers

function giftFor(state: 'wrapped' | 'open', width: number): Gift {
  return createGift({
    state,
    width,
    toLine: envelope.to ? t('tagTo', { name: envelope.to }) : undefined,
    fromLine: envelope.from ? t('tagFrom', { name: envelope.from }) : undefined,
    label: t(state === 'open' ? 'giftOpen' : 'giftWrapped'),
  });
}

function messageCard(message: string): HTMLElement {
  const p = h('p', {});
  for (const segment of linkify(message)) {
    p.append(
      segment.kind === 'link'
        ? h('a', { href: segment.href, target: '_blank', rel: 'noopener noreferrer nofollow' }, segment.text)
        : document.createTextNode(segment.text),
    );
  }
  return h('section', { class: 'paper', 'aria-label': t('message') }, p);
}

function errorPage(art: Element, title: string, body: string): HTMLElement {
  return h(
    'main',
    { class: 'page center' },
    header(() => redraw()),
    h('div', { class: 'error-art' }, art),
    h('h1', {}, title),
    h('p', { class: 'lead' }, body),
    footer(),
  );
}

async function loadContent(token: string, key: CryptoKey): Promise<Content> {
  if (!info) throw new Error('no info');
  const manifest = await openJson<Manifest>(key, 'manifest', await api.manifest(giftId, token));
  let failed = 0;
  const files: GiftFile[] = [];
  for (const [index, meta] of manifest.files.entries()) {
    try {
      const sealed = await api.file(giftId, index, token);
      files.push({ name: meta.name, size: meta.size, data: await openBlob(key, `file-${index}`, sealed) });
    } catch (error) {
      if (error instanceof DecryptError) throw error;
      failed += 1;
    }
  }
  return { manifest, files, failed };
}

/** Loads a gift this tab has already unwrapped. False if the server doesn't know the token any more. */
async function loadAgain(token: string, key: CryptoKey): Promise<boolean> {
  try {
    content = await loadContent(token, key);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    tabTokens.remove(giftId);
    return false;
  }
  return true;
}

/** Follows the checkbox as it is now: after a failed load, the recipient can change it and try again. */
async function rememberOrForget(token: string, contentKey: CryptoKey, since: number): Promise<void> {
  if (!info) return;
  rememberFailed = false;
  if (!remember) return store.forgetToken(giftId, token);
  rememberFailed = !(await store.remember(
    {
      giftId,
      role: 'recipient',
      token,
      contentKey,
      unwrappedAt: new Date().toISOString(),
      expiresAt: info.expiresAt,
    },
    since,
  ));
}

// ------------------------------------------------------------------ actions

async function startUnwrap(password?: string): Promise<void> {
  if (!info) return;
  const since = forgetCount();
  const keys = await deriveKeys(secret, fromBase64Url(info.salt), password);
  const kept = tabTokens.get(giftId);
  if (kept) {
    try {
      if (await loadAgain(kept, keys.contentKey)) {
        await rememberOrForget(kept, keys.contentKey, since);
        return go({ kind: 'revealed', fresh: false });
      }
    } catch (error) {
      if (error instanceof DecryptError) return go(info.hasPassword ? { kind: 'password', wrong: true } : { kind: 'broken' });
      throw error;
    }
  }
  let token: string;
  try {
    token = (await api.unwrap(giftId, toBase64Url(keys.unwrapProof))).unwrapToken;
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'wrong_proof') return go({ kind: 'password', wrong: true });
      if (error.code === 'unwrap_limit') return go({ kind: 'limit', max: info.maxUnwraps });
      if (error.status === 423) {
        info.unlockAt = String(error.body.unlockAt ?? info.unlockAt);
        return go({ kind: 'locked' });
      }
      if (error.status === 404 || error.status === 410) return go({ kind: 'gone' });
      const message = error.status === 429 ? t('rateLimited') : t('genericError');
      return go(info.hasPassword ? { kind: 'password', error: message } : { kind: 'ready', error: message });
    }
    throw error;
  }
  if (since === forgetCount()) tabTokens.put(giftId, token);
  await rememberOrForget(token, keys.contentKey, since);
  // Load while the animation plays; reveal when both are done.
  const loading = loadContent(token, keys.contentKey);
  go({ kind: 'unwrapping' });
  try {
    const [loaded] = await Promise.all([loading, unwrapDone]);
    content = loaded;
    go({ kind: 'revealed', fresh: true });
  } catch (error) {
    go(error instanceof DecryptError ? { kind: 'broken' } : { kind: 'ready', error: t('genericError') });
  }
}

// ------------------------------------------------------------------ views

function lockedView(): HTMLElement {
  if (!info?.unlockAt) return readyView();
  const unlockAt = Date.parse(info.unlockAt);
  const numbers = [h('strong', {}), h('strong', {}), h('strong', {})];
  const labels = [h('span', {}), h('span', {}), h('span', {})];
  const timer = h(
    'div',
    { class: 'countdown', role: 'timer' },
    numbers.map((n, i) => h('div', {}, n, labels[i])),
  );
  const tick = () => {
    const left = unlockAt - serverNow();
    if (left <= 0) {
      window.clearInterval(countdownTimer);
      go({ kind: 'ready' });
      return;
    }
    const minutesTotal = Math.ceil(left / 60000);
    const parts = [Math.floor(minutesTotal / 1440), Math.floor((minutesTotal % 1440) / 60), minutesTotal % 60];
    const units = countdownUnits(parts[0], parts[1], parts[2]);
    parts.forEach((value, i) => {
      numbers[i].textContent = String(value);
      labels[i].textContent = units[i];
    });
    timer.setAttribute('aria-label', parts.map((v, i) => `${v} ${units[i]}`).join(', '));
  };
  tick();
  window.clearInterval(countdownTimer);
  countdownTimer = window.setInterval(tick, 1000);
  return h(
    'main',
    { class: 'page center' },
    header(() => redraw()),
    giftFor('wrapped', 290).element,
    h('h1', {}, t('lockedTitle')),
    h('p', { class: 'lead' }, t('lockedWhen', { date: formatMoment(info.unlockAt) })),
    timer,
    h('p', { class: 'small' }, t('lockedHint')),
    footer(),
  );
}

function readyView(): HTMLElement {
  if (!info) return h('main', {});
  const left = info.maxUnwraps - info.unwrapsUsed;
  const error = view.kind === 'ready' ? view.error : undefined;
  const busy = view.kind === 'ready' && view.busy;
  const reload = view.kind === 'ready' && view.reload;
  const button = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      disabled: busy,
      onclick: () => {
        if (!info) return;
        if (reload) return location.reload();
        if (info.hasPassword) return go({ kind: 'password' });
        go({ kind: 'ready', busy: true });
        startUnwrap().catch(() => go({ kind: 'ready', error: t('genericError') }));
      },
    },
    t('unwrap'),
  );
  return h(
    'main',
    { class: 'page center' },
    header(() => redraw()),
    giftFor('wrapped', 290).element,
    h('h1', {}, t('readyTitle')),
    info.unwrapsUsed >= NEAR_LIMIT_FROM && left > 0 ? h('div', { class: 'note', role: 'note' }, icon('alert', 20), h('span', {}, nearLimit(left))) : null,
    reload
      ? null
      : rememberBox(remember, t('rememberOpened'), (checked) => {
          remember = checked;
        }),
    button,
    error ? h('p', { class: 'error-text', role: 'alert' }, error) : null,
    footer(),
  );
}

function passwordView(): HTMLElement {
  const state = view.kind === 'password' ? view : { kind: 'password' as const };
  const input = h('input', {
    id: 'gift-password',
    class: 'input',
    type: 'password',
    autocomplete: 'off',
    required: true,
    'aria-invalid': state.wrong ? 'true' : 'false',
    'aria-describedby': state.wrong ? 'gift-password-error' : undefined,
  });
  const submit = h('button', { type: 'submit', class: 'btn', disabled: state.busy }, t('unwrap'));
  const form = h(
    'form',
    {
      class: 'field',
      onsubmit: (event: Event) => {
        event.preventDefault();
        const value = input.value;
        if (!value) return;
        go({ kind: 'password', busy: true });
        startUnwrap(value).catch(() => go({ kind: 'password', error: t('genericError') }));
      },
    },
    h('label', { for: 'gift-password' }, t('password')),
    input,
    state.wrong ? h('p', { id: 'gift-password-error', class: 'error-text', role: 'alert' }, t('passwordWrong')) : null,
    state.error ? h('p', { class: 'error-text', role: 'alert' }, state.error) : null,
    envelope.hint ? h('p', { class: 'small' }, `${t('hintFromSender')} `, h('strong', {}, envelope.hint)) : null,
    submit,
  );
  form.classList.add('password-form');
  queueMicrotask(() => input.focus());
  return h(
    'main',
    { class: 'page center' },
    header(() => redraw()),
    giftFor('wrapped', 170).element,
    h('h1', {}, t('passwordTitle')),
    form,
    footer(),
  );
}

function unwrappingView(): HTMLElement {
  const gift = giftFor('wrapped', 340);
  const stage = h('button', { type: 'button', class: 'gift-stage', 'aria-label': t('skip') }, gift.element);
  const skip = h('button', { type: 'button', class: 'btn-outline' }, t('skip'));
  skip.addEventListener('click', () => stage.click());
  unwrapDone = new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      gift.play(stage).then(resolve);
    });
  });
  if (view.kind === 'unwrapping' && view.preview) {
    unwrapDone.then(() => go({ kind: 'owner' }));
  }
  document.body.classList.add('glow');
  return h('main', { class: 'page center' }, h('div', { class: 'header' }, h('span', { class: 'wordmark' }, t('brand'))), stage, h('div', { class: 'footer' }, skip));
}

function contentBlocks(c: Content): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  if (c.manifest.message?.trim()) blocks.push(messageCard(c.manifest.message));
  if (c.manifest.files.length) {
    blocks.push(h('h2', { class: 'muted files-heading' }, filesCount(c.manifest.files.length)));
    for (const file of c.files) blocks.push(fileCard(file));
    if (c.failed) blocks.push(h('p', { class: 'error-text' }, t('downloadLimit')));
  }
  return blocks;
}

function expiryNote(c: Content): HTMLElement | null {
  if (!info) return null;
  // Only ask to download files when there are some.
  const key = c.manifest.files.length ? 'expiresNoteFiles' : 'expiresNote';
  return h('p', { class: 'small row' }, icon('clock', 20), h('span', {}, t(key, { date: formatDay(info.expiresAt) })));
}

function revealedView(): HTMLElement {
  if (!content || !info) return h('main', {});
  document.body.classList.add('glow');
  const fresh = view.kind === 'revealed' && view.fresh;
  const side = h(
    'div',
    { class: 'revealed-side' },
    giftFor('open', 260).element,
    envelope.from
      ? h('div', { class: 'byline' }, h('span', { class: 'eyebrow' }, t('giftFrom')), h('h1', {}, envelope.from))
      : h('h1', {}, t('aGiftForYou')),
    envelope.to ? h('p', { class: 'lead' }, t('forLine', { name: envelope.to })) : null,
  );
  const main = h(
    'div',
    { class: 'revealed-main' },
    rememberFailed ? rememberFailedNote(t('rememberOpenedFailed')) : null,
    contentBlocks(content),
    expiryNote(content),
  );
  if (fresh) main.classList.add('fade-in');
  return h('main', { class: 'page wide' }, header(() => redraw()), h('div', { class: 'revealed-grid' }, side, main), footer());
}

function ownerView(): HTMLElement {
  if (!content || !info || !owner) return h('main', {});
  const record = owner;
  const used = info.unwrapsUsed;
  const copyButton = h('button', { type: 'button', class: 'btn' }, t('copyLink'));
  copyButton.addEventListener('click', async () => {
    if (await copyText(record.giftLink)) copyButton.textContent = t('copied');
  });
  const meter = h(
    'div',
    { class: 'meter', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': info.maxUnwraps, 'aria-valuenow': used },
    Array.from({ length: info.maxUnwraps }, (_, i) => h('span', { class: i < used ? 'on' : '' })),
  );
  const banner = h(
    'section',
    { class: 'card note-card' },
    h('h1', { class: 'h1' }, t('ownerTitle')),
    h('p', { class: 'small' }, t('ownerBody')),
    h('div', { class: 'field' }, h('span', { class: 'label' }, t('unwrappedCount', { u: used, max: info.maxUnwraps })), meter),
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, t('unlocks')),
      h('dd', {}, info.unlockAt ? formatMoment(info.unlockAt) : t('unlocksNow')),
      h('dt', {}, t('expires')),
      h('dd', {}, formatDay(info.expiresAt)),
    ),
    copyButton,
    h('button', { type: 'button', class: 'btn-outline', onclick: () => go({ kind: 'unwrapping', preview: true }) }, t('playUnwrap')),
    h('a', { class: 'btn-outline btn-danger', href: record.deleteLink }, t('deleteGift')),
  );
  return h(
    'main',
    { class: 'page wide' },
    header(() => redraw()),
    h(
      'div',
      { class: 'revealed-grid' },
      h('div', { class: 'revealed-side' }, banner),
      h('div', { class: 'revealed-main' }, giftFor('open', 220).element, contentBlocks(content)),
    ),
    footer(),
  );
}

function render(): HTMLElement {
  if (view.kind !== 'locked') window.clearInterval(countdownTimer);
  if (view.kind !== 'revealed' && view.kind !== 'unwrapping') document.body.classList.remove('glow');
  switch (view.kind) {
    case 'loading':
      return h('main', { class: 'page center', 'aria-busy': 'true' }, h('div', { class: 'header' }, h('span', { class: 'wordmark' }, t('brand'))));
    case 'incomplete':
      return errorPage(icon('brokenLink', 120), t('incompleteTitle'), t('incompleteBody'));
    case 'gone':
      return errorPage(icon('emptyBox', 120), t('goneTitle'), t('goneBody'));
    case 'broken':
      return errorPage(icon('brokenLink', 120), t('brokenTitle'), t('brokenBody'));
    case 'limit':
      return errorPage(
        h(
          'div',
          { class: 'meter limit-meter' },
          Array.from({ length: view.max }, () => h('span', { class: 'on' })),
        ),
        t('limitTitle', { n: view.max }),
        t('limitBody'),
      );
    case 'locked':
      return lockedView();
    case 'ready':
      return readyView();
    case 'password':
      return passwordView();
    case 'unwrapping':
      return unwrappingView();
    case 'revealed':
      return revealedView();
    case 'owner':
      return ownerView();
  }
}

const redraw = mount(render);

// ------------------------------------------------------------------ start

async function start(): Promise<void> {
  setLang(preferredLang(), false);
  const match = location.pathname.match(/^\/g\/([A-Za-z0-9]{12})\/?$/);
  if (!match) return go({ kind: 'gone' });
  giftId = match[1];
  try {
    secret = fromBase64Url(location.hash.slice(1));
  } catch {
    return go({ kind: 'incomplete' });
  }
  if (secret.length !== LINK_SECRET_BYTES) return go({ kind: 'incomplete' });

  const record = await store.get(giftId);
  try {
    info = await api.gift(giftId);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 410)) {
      if (isGoneError(error)) {
        await store.remove(giftId);
        tabTokens.remove(giftId);
      }
      return go({ kind: 'gone' });
    }
    return go({ kind: 'ready', error: t('genericError') });
  }
  serverOffset = Date.parse(info.serverTime) - Date.now();

  let contentKey: CryptoKey;
  try {
    const keys = await deriveKeys(secret, fromBase64Url(info.salt));
    contentKey = keys.contentKey;
    envelope = await openJson<Envelope>(keys.envelopeKey, 'envelope', fromBase64Url(info.envelope));
  } catch {
    return go({ kind: 'broken' });
  }
  if (envelope.lang === 'cs' || envelope.lang === 'en') setLang(envelope.lang, false);

  if (record) {
    const token = record.role === 'owner' ? record.deleteToken : record.token;
    try {
      content = await loadContent(token, record.contentKey);
      if (record.role === 'recipient') return go({ kind: 'revealed', fresh: false });
      owner = record;
      return go({ kind: 'owner' });
    } catch (error) {
      if (error instanceof DecryptError) return go({ kind: 'broken' });
      // Only a token the server doesn't know makes the record useless. Anything else can pass, so the
      // button then loads the page again instead of using up an unwrap.
      if (!(error instanceof ApiError) || error.status !== 401) return go({ kind: 'ready', error: t('genericError'), reload: true });
      await store.forgetToken(giftId, token);
    }
  }

  const kept = tabTokens.get(giftId);
  if (kept) {
    // With a password, the key can't be derived without asking for it again; the token still spares an unwrap.
    if (info.hasPassword) return go({ kind: 'password' });
    try {
      if (await loadAgain(kept, contentKey)) return go({ kind: 'revealed', fresh: false });
    } catch (error) {
      return go(error instanceof DecryptError ? { kind: 'broken' } : { kind: 'ready', error: t('genericError') });
    }
  }

  if (info.unwrapsUsed >= info.maxUnwraps) return go({ kind: 'limit', max: info.maxUnwraps });
  if (info.unlockAt && Date.parse(info.unlockAt) > serverNow()) return go({ kind: 'locked' });
  go({ kind: 'ready' });
}

start().catch(() => go({ kind: 'ready', error: t('genericError') }));
