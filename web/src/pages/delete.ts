// /g/<giftId>/delete#<linkSecret>.<deleteToken>: the sender deletes a gift.

import { api, ApiError, type GiftInfo } from '../api';
import { LINK_SECRET_BYTES, deriveKeys, fromBase64Url, openJson } from '../crypto';
import { h, icon } from '../dom';
import { createGift } from '../gift';
import { formatDay, preferredLang, setLang, t } from '../i18n';
import { store } from '../store';
import { footer, header, mount } from '../ui';

type View =
  | { kind: 'loading' }
  | { kind: 'bad' }
  | { kind: 'gone' }
  | { kind: 'confirm'; busy?: boolean; error?: string }
  | { kind: 'deleted' };

let view: View = { kind: 'loading' };
let giftId = '';
let token = '';
let info: GiftInfo | null = null;
let names: { to?: string; from?: string } = {};

function go(next: View): void {
  view = next;
  redraw();
}

async function remove(): Promise<void> {
  go({ kind: 'confirm', busy: true });
  try {
    await api.remove(giftId, token);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 410)) return go({ kind: 'gone' });
    if (error instanceof ApiError && error.status === 403) return go({ kind: 'confirm', error: t('deleteForbidden') });
    return go({ kind: 'confirm', error: t('genericError') });
  }
  await store.remove(giftId);
  go({ kind: 'deleted' });
}

function simple(title: string, body: string | null, art: Element): HTMLElement {
  return h(
    'main',
    { class: 'page center' },
    header(() => redraw()),
    h('div', { class: 'error-art' }, art),
    h('h1', {}, title),
    body ? h('p', { class: 'lead' }, body) : null,
    h('a', { class: 'btn-outline', href: '/zabalit' }, t('goToCreate')),
    footer(),
  );
}

function render(): HTMLElement {
  switch (view.kind) {
    case 'loading':
      return h('main', { class: 'page', 'aria-busy': 'true' });
    case 'bad':
      return simple(t('deleteBadLink'), null, icon('brokenLink', 120));
    case 'gone':
      return simple(t('goneTitle'), t('goneBody'), icon('emptyBox', 120));
    case 'deleted':
      return simple(t('deleted'), null, icon('emptyBox', 120));
    case 'confirm': {
      const state = view;
      return h(
        'main',
        { class: 'page center' },
        header(() => redraw()),
        createGift({
          state: 'wrapped',
          width: 200,
          toLine: names.to ? t('tagTo', { name: names.to }) : undefined,
          fromLine: names.from ? t('tagFrom', { name: names.from }) : undefined,
          label: t('giftWrapped'),
        }).element,
        h('h1', {}, t('deleteTitle')),
        h('p', { class: 'lead' }, t('deleteLead')),
        info
          ? h('dl', { class: 'facts' }, h('dt', {}, t('expires')), h('dd', {}, formatDay(info.expiresAt)))
          : null,
        info ? h('p', { class: 'small' }, t('unwrappedCount', { u: info.unwrapsUsed, max: info.maxUnwraps })) : null,
        state.error ? h('p', { class: 'error-text', role: 'alert' }, state.error) : null,
        h(
          'button',
          { type: 'button', class: 'btn-outline btn-danger', disabled: state.busy, onclick: () => void remove() },
          t('deleteConfirm'),
        ),
        footer(),
      );
    }
  }
}

const redraw = mount(render);

async function start(): Promise<void> {
  setLang(preferredLang(), false);
  const match = location.pathname.match(/^\/g\/([A-Za-z0-9]{12})\/delete\/?$/);
  const [secretText, tokenText] = location.hash.slice(1).split('.');
  if (!match || !secretText || !tokenText) return go({ kind: 'bad' });
  giftId = match[1];
  token = tokenText;
  try {
    info = await api.gift(giftId);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 410)) return go({ kind: 'gone' });
    return go({ kind: 'confirm', error: t('genericError') });
  }
  try {
    const secret = fromBase64Url(secretText);
    if (secret.length === LINK_SECRET_BYTES) {
      const keys = await deriveKeys(secret, fromBase64Url(info.salt));
      names = await openJson(keys.envelopeKey, 'envelope', fromBase64Url(info.envelope));
    }
  } catch {
    // Names are a convenience; deleting works without them.
  }
  go({ kind: 'confirm' });
}

start().catch(() => go({ kind: 'confirm', error: t('genericError') }));
