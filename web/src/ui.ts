// Page chrome shared by every page: header with language switch, footer with the encryption line.

import '@fontsource-variable/fraunces';
import '@fontsource-variable/inter';
import './styles.css';
import { h, icon } from './dom';
import { removeGoneGifts } from './expiry';
import { lang, setLang, t, type Lang } from './i18n';
import { forgetWithOtherTabs } from './store';

export const SOURCE_URL = 'https://github.com/hamacekh/Unwrap';

export function header(
  onLangChange: (lang: Lang) => void,
  leading?: HTMLElement,
  actions: HTMLElement[] = [],
): HTMLElement {
  const toggle = h(
    'button',
    {
      type: 'button',
      class: 'pill',
      'aria-label': t('switchLangLabel'),
      onclick: () => {
        const next: Lang = lang() === 'cs' ? 'en' : 'cs';
        setLang(next);
        onLangChange(next);
      },
    },
    t('switchLang'),
  );
  return h(
    'header',
    { class: 'header' },
    leading ?? h('a', { class: 'wordmark', href: '/' }, t('brand')),
    actions.length ? h('div', { class: 'header-actions' }, actions, toggle) : toggle,
  );
}

export function footer(options: { info?: boolean; source?: boolean } = {}): HTMLElement {
  const links = [
    options.info === false ? null : h('a', { href: '/info' }, t('footerInfo')),
    h('a', { href: '/info#soukromi' }, t('footerPrivacy')),
    h('a', { href: '/info#zneuziti' }, t('footerAbuse')),
    options.source ? h('a', { href: SOURCE_URL, rel: 'noopener noreferrer' }, t('footerSource')) : null,
  ];
  return h(
    'footer',
    { class: 'footer' },
    h('span', { class: 'lockline' }, icon('lock', 14), t('footerEncrypted')),
    h('nav', { 'aria-label': t('footerInfo') }, links),
  );
}

/** Off by default: ticking it is the consent to remember a gift for longer than this tab. */
export function rememberBox(checked: boolean, help: string, onChange: (checked: boolean) => void): HTMLElement {
  const input = h('input', { type: 'checkbox', id: 'remember', 'aria-describedby': 'remember-help' });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h(
    'div',
    { class: 'check' },
    input,
    h('div', {}, h('label', { for: 'remember' }, t('remember')), h('p', { class: 'small muted', id: 'remember-help' }, help)),
  );
}

/** The user ticked the box, but the gift isn't remembered: the browser refused, or all were forgotten meanwhile. */
export function rememberFailedNote(text: string): HTMLElement {
  return h('div', { class: 'note', role: 'alert' }, icon('alert', 20), h('span', {}, text));
}

export function backLink(href: string): HTMLElement {
  return h('a', { class: 'back', href }, icon('back', 20), t('back'));
}

/** Renders a page into #app; `render` is called again whenever the language changes. */
export function mount(render: () => HTMLElement, title: () => string = () => t('brand')): () => void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app missing');
  const draw = () => {
    root.replaceChildren(render());
    document.title = title();
  };
  draw();
  forgetWithOtherTabs();
  void removeGoneGifts();
  return draw;
}
