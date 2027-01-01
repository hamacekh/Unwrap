// /info: plain-language explanation of what Dárečky encrypt, and how to report abuse.

import { api } from '../api';
import { h, icon, type IconName } from '../dom';
import { daysText, lang, preferredLang, setLang } from '../i18n';
import { store } from '../store';
import { backLink, footer, header, mount, SOURCE_URL } from '../ui';

const copy = {
  cs: {
    title: 'Jak Dárečky chrání tvůj dárek',
    lead: 'Dárečky používají koncové šifrování. Dárek se zamkne už u toho, kdo ho posílá, a odemknout ho jde jen na druhém konci, u obdarovaného. Nikdo mezi nimi do něj nevidí, ani náš server.',
    howTitle: 'Jak to funguje',
    how: 'Představ si zamčenou krabici. Dárce ji zamkne u sebe v prohlížeči a klíč vloží do odkazu, za znak #. Tahle část odkazu se k nám nikdy neposílá. Na serveru tak hlídáme jen zamčenou krabici a otevřít ji nemůžeme, ani kdybychom chtěli.',
    nodes: [
      ['Ty', 'zamkneš dárek ve svém prohlížeči'],
      ['Server', 'drží jen zamčená data, klíč nemá'],
      ['Obdarovaný', 'odemkne dárek klíčem z odkazu'],
    ],
    arrowLabel: 'zamčeno',
    key: ['klíč', 'v odkazu'],
    password: 'Můžeš přidat i heslo. Pak dárek otevře jen ten, kdo má odkaz i heslo.',
    lockedTitle: 'Co je zamčené (zašifrované)',
    locked: ['Vzkaz', 'Soubory i jejich názvy', 'Jména na visačce „Pro“ a „Od“', 'Nápověda k heslu. Samotné heslo k nám vůbec neodchází.'],
    seenTitle: 'Co vidíme my',
    seenLead: 'Aby dárek fungoval, server musí vědět pár věcí. Nic z toho neprozradí, co v dárku je.',
    seen: [
      'Adresu dárku bez klíče, tedy část odkazu před znakem #',
      'Kdy se dárek dá rozbalit a kdy zmizí',
      'Kolik má souborů a jak jsou velké',
      'Jestli je zamčený heslem',
      'Kolikrát a kdy byl rozbalen',
      'Tvoji IP adresu, jen na chvíli kvůli ochraně před zneužitím. Aplikace ji neukládá; hosting Railway ji krátce drží ve svých provozních záznamech.',
    ],
    browserTitle: 'Co si pamatuje tvůj prohlížeč',
    browserLead:
      'Cookies nepoužíváme a nikoho nesledujeme. Všechno, co se tu ukládá, prohlížeč zapomene se zavřením panelu. Dárek si pamatuje déle, jen když to zaškrtneš. Proto tu není žádná lišta se souhlasem.',
    browser: [
      'Přístupový kód dárku, který rozbalíš, aby se obnovení stránky nezapočítalo jako další rozbalení. Jen do zavření panelu.',
      'Jazyk, když ho přepneš tlačítkem. Jen do zavření panelu.',
      'Dárek, u kterého zaškrtneš „Zapamatovat si dárek“: jeho adresu, klíč a přístupový kód. Když ho posíláš ty, i odkaz na něj a odkaz pro smazání. Dokud dárek nevyprší, nejvýš {days}.',
    ],
    browserEnd:
      'Záznam o vypršeném dárku smažeme, až v tomhle prohlížeči znovu otevřeš Dárečky a stránka se spojí se serverem. Když se to nepovede, zkusí to při další návštěvě. Smazat všechny můžeš i hned. Rozbalené dárky se pak při dalším otevření započítají znovu a ke svým se dostaneš jen přes odkazy, které máš uložené jinde.',
    forget: 'Zapomenout všechny dárky',
    forgotten: 'Prohlížeč si už žádné dárky nepamatuje.',
    forgetFailed: 'Nepovedlo se to. Smaž data stránky v nastavení prohlížeče.',
    privacyTitle: 'Osobní údaje',
    controller: 'Správce',
    privacy: [
      [
        'IP adresa a typ prohlížeče',
        'Potřebujeme je k provozu a k ochraně před zneužitím, což je náš oprávněný zájem (čl. 6 odst. 1 písm. f) GDPR). Aplikace drží IP adresu jen v paměti, asi den. Záznamy hostingu se mažou po 7 dnech.',
      ],
      [
        'Zašifrovaný dárek a údaje o něm',
        'Bez nich by služba, o kterou žádáš, nefungovala (čl. 6 odst. 1 písm. b) GDPR). Dárek je dostupný nejvýš {days}. Pak ho už nikdo neotevře a smaže ho nejbližší úklid. Když web nikdo nepoužívá, server spí a úklid proběhne, až ho zase někdo otevře. Smazat dárek můžeš i dřív.',
      ],
      [
        'Komu je předáváme',
        'Jen hostingu Railway, který je pro nás zpracovává. Server i úložiště jsou v Nizozemsku. Část údajů Railway zpracovává v USA. Je přihlášený k rámci EU–USA pro ochranu osobních údajů (Data Privacy Framework).',
      ],
      [
        'Tvoje práva',
        'Můžeš chtít přístup ke svým údajům, jejich opravu, výmaz, omezení nebo přenesení a můžeš vznést námitku. Napiš na kontakt výše. Stížnost můžeš podat u Úřadu pro ochranu osobních údajů (uoou.gov.cz).',
      ],
      [
        'Dobré vědět',
        'Údaje nám dávat nemusíš, bez IP adresy se ale stránka nenačte. O nikom nerozhodujeme automaticky.',
      ],
    ],
    careTitle: 'Na co si dát pozor',
    care: [
      'Kdo má celý odkaz a heslo, může dárek otevřít. Posílej ho jen tomu, komu patří.',
      'Dárek vydrží {days} a rozbalit jde nejvýš 10×. Pak zmizí.',
    ],
    codeBefore: 'Zamykání dělá kód, který stránka načte z našeho serveru. Je veřejný na ',
    codeLink: 'GitHubu',
    codeAfter: ', takže si kdokoli může ověřit, co dělá.',
    abuseTitle: 'Nahlásit zneužití',
    abuse:
      'Přišel ti dárek s něčím nezákonným nebo škodlivým? Napiš nám a pošli jen část odkazu před znakem #. Podle ní dárek najdeme a smažeme. Jeho obsah vidět nepotřebujeme, a ani nemůžeme.',
    abuseButton: 'Napsat na {contact}',
    abuseMissing: 'Kontakt pro hlášení zatím není nastavený.',
  },
  en: {
    title: 'How Dárečky protects your gift',
    lead: 'Dárečky uses end-to-end encryption. The gift is locked on the sender’s side and can be unlocked only at the other end, by the recipient. Nobody in between can look inside, not even our server.',
    howTitle: 'How it works',
    how: 'Picture a locked box. The sender locks it in their own browser and puts the key into the link, after the # sign. That part of the link is never sent to us. All we keep is the locked box, and we couldn’t open it even if we wanted to.',
    nodes: [
      ['You', 'lock the gift in your browser'],
      ['Server', 'holds only locked data, never the key'],
      ['Recipient', 'unlocks it with the key from the link'],
    ],
    arrowLabel: 'locked',
    key: ['key', 'in the link'],
    password: 'You can add a password too. Then only someone with both the link and the password can open the gift.',
    lockedTitle: 'What is locked (encrypted)',
    locked: ['The message', 'The files and their names', 'The names on the “To” and “From” tag', 'The password hint. The password itself never reaches us.'],
    seenTitle: 'What we can see',
    seenLead: 'For the gift to work, the server needs to know a few things. None of them reveals what is inside.',
    seen: [
      'The gift’s address without the key, the part of the link before #',
      'When the gift can be unwrapped and when it disappears',
      'How many files it has and how big they are',
      'Whether it is locked with a password',
      'How often and when it was unwrapped',
      'Your IP address, briefly, to prevent abuse. The app doesn’t store it; the Railway hosting keeps it briefly in its operational logs.',
    ],
    browserTitle: 'What your browser remembers',
    browserLead:
      'We use no cookies and track nobody. Your browser forgets everything stored here when you close the tab. It remembers a gift for longer only if you tick the box. That’s why there is no consent banner here.',
    browser: [
      'The access code of a gift you unwrap, so that reloading the page doesn’t count as another unwrap. Only until you close the tab.',
      'The language, if you switch it with the button. Only until you close the tab.',
      'A gift for which you tick “Remember this gift”: its address, key and access code. If you are the sender, also its link and delete link. Until the gift expires, {days} at most.',
    ],
    browserEnd:
      'We delete the record of an expired gift when you open Dárečky in this browser again and the page reaches the server. If it can’t, it tries again on your next visit. You can also delete them all now. Gifts you unwrapped will then count again the next time you open them, and you can get to your own only with links you saved elsewhere.',
    forget: 'Forget all gifts',
    forgotten: 'Your browser no longer remembers any gifts.',
    forgetFailed: 'That didn’t work. Clear this site’s data in your browser settings.',
    privacyTitle: 'Personal data',
    controller: 'Controller',
    privacy: [
      [
        'IP address and browser type',
        'We need them to run the service and prevent abuse, which is our legitimate interest (Art. 6(1)(f) GDPR). The app keeps the IP address only in memory, for about a day. Hosting logs are deleted after 7 days.',
      ],
      [
        'The encrypted gift and its details',
        'Without them the service you ask for wouldn’t work (Art. 6(1)(b) GDPR). A gift is available for {days} at most. After that nobody can open it and the next cleanup deletes it. When nobody uses the site, the server sleeps, and the cleanup runs once someone opens it again. You can delete the gift sooner.',
      ],
      [
        'Who gets them',
        'Only the Railway hosting, which processes them for us. The server and storage are in the Netherlands. Railway processes some data in the USA. It is certified under the EU–US Data Privacy Framework.',
      ],
      [
        'Your rights',
        'You can ask for access to your data, for its correction, erasure, restriction or transfer, and you can object. Write to the contact above. You can complain to the Czech data protection authority (uoou.gov.cz).',
      ],
      [
        'Good to know',
        'You don’t have to give us any data, but the page can’t load without an IP address. We make no automated decisions about anyone.',
      ],
    ],
    careTitle: 'Good to know',
    care: [
      'Anyone with the whole link and the password can open the gift. Send it only to the person it’s for.',
      'A gift lasts {days} and can be unwrapped at most 10 times. Then it disappears.',
    ],
    codeBefore: 'The locking is done by code the page loads from our server. It is public on ',
    codeLink: 'GitHub',
    codeAfter: ', so anyone can check what it does.',
    abuseTitle: 'Report abuse',
    abuse:
      'Received a gift with something illegal or harmful? Write to us and send only the part of the link before the # sign. That’s enough to find and delete the gift. We don’t need to see what’s inside, and we can’t.',
    abuseButton: 'Write to {contact}',
    abuseMissing: 'No abuse contact is configured yet.',
  },
};

let contact = '';
let controllerName = '';
let giftTtlDays = 90;
let forgetState: 'idle' | 'done' | 'failed' = 'idle';

/** You → server → recipient carry only locked data; the key takes the dashed route in the link. */
function keyFlow(c: (typeof copy)['cs']): HTMLElement {
  const nodeIcons: IconName[] = ['laptop', 'server', 'phone'];
  const items: HTMLElement[] = [];
  c.nodes.forEach(([who, what], i) => {
    if (i > 0) {
      items.push(
        h('li', { class: 'flow-link', 'aria-hidden': 'true' }, h('span', { class: 'flow-arrow' }), h('span', { class: 'flow-label' }, c.arrowLabel)),
      );
    }
    items.push(h('li', { class: 'flow-node' }, icon(nodeIcons[i]!, 28), h('span', {}, h('b', {}, who), h('br'), what)));
  });
  return h(
    'div',
    { class: 'flow' },
    h(
      'div',
      { class: 'keypath', 'aria-hidden': 'true' },
      h('span', { class: 'keybadge' }, icon('key', 18, 'gold'), h('span', {}, h('span', {}, c.key[0]), ' ', h('span', {}, c.key[1]))),
    ),
    h('ol', { class: 'flow-nodes' }, items),
  );
}

function render(): HTMLElement {
  const c = copy[lang()];
  const withDays = (text: string) => text.replace('{days}', daysText(giftTtlDays));
  const list = (items: string[], glyph: 'lock' | 'eye', gold: boolean) =>
    h('ul', { class: `ticks${gold ? ' gold' : ''}` }, items.map((item) => h('li', {}, icon(glyph, 18), h('span', {}, item))));
  const mail = contact.includes('@') ? `mailto:${contact}` : contact.startsWith('https://') ? contact : '';
  return h(
    'main',
    { class: 'page' },
    header(() => redraw(), backLink('/')),
    h('div', { class: 'field' }, h('h1', {}, c.title), h('p', { class: 'lead' }, c.lead)),
    h(
      'section',
      { class: 'field' },
      h('h2', { class: 'display' }, c.howTitle),
      h('p', { class: 'small' }, c.how),
      keyFlow(c),
      h('p', { class: 'small' }, c.password),
    ),
    h('section', { class: 'card' }, h('h2', {}, c.lockedTitle), list(c.locked, 'lock', true)),
    h('section', { class: 'card' }, h('h2', {}, c.seenTitle), h('p', { class: 'small' }, c.seenLead), list(c.seen, 'eye', false)),
    h(
      'section',
      { class: 'card', id: 'soukromi' },
      h('h2', {}, c.browserTitle),
      h('p', { class: 'small' }, c.browserLead),
      list(c.browser.map(withDays), 'eye', false),
      h('p', { class: 'small' }, c.browserEnd),
      forgetState === 'done'
        ? h('p', { class: 'small', role: 'status' }, c.forgotten)
        : h('button', { type: 'button', class: 'btn-outline', onclick: () => void forget() }, c.forget),
      forgetState === 'failed' ? h('p', { class: 'error-text', role: 'alert' }, c.forgetFailed) : null,
    ),
    h(
      'section',
      { class: 'card' },
      h('h2', {}, c.privacyTitle),
      [[c.controller, [controllerName, contact].filter(Boolean).join(', ')], ...c.privacy]
        .filter(([, text]) => text)
        .map(([term, text]) => h('p', { class: 'small' }, h('b', {}, `${term}: `), withDays(text))),
    ),
    h(
      'section',
      { class: 'field' },
      h('h2', { class: 'display' }, c.careTitle),
      h(
        'ul',
        { class: 'bullets' },
        c.care.map((item) => h('li', {}, withDays(item))),
        h('li', {}, c.codeBefore, h('a', { href: SOURCE_URL, rel: 'noopener noreferrer' }, c.codeLink), c.codeAfter),
      ),
    ),
    h(
      'section',
      { class: 'card plain abuse', id: 'zneuziti' },
      h('h2', { class: 'display' }, c.abuseTitle),
      h('p', { class: 'small' }, c.abuse),
      mail
        ? h('a', { class: 'btn-outline', href: mail }, c.abuseButton.replace('{contact}', contact))
        : h('p', { class: 'small muted' }, c.abuseMissing),
    ),
    footer({ info: false }),
  );
}

async function forget(): Promise<void> {
  forgetState = (await store.forgetAll()) ? 'done' : 'failed';
  redraw();
}

setLang(preferredLang(), false);
const redraw = mount(render);
api
  .config()
  .then((config) => {
    contact = config.abuseContact;
    controllerName = config.controllerName;
    giftTtlDays = config.giftTtlDays;
    redraw();
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  })
  .catch(() => undefined);
