// /info: plain-language explanation of what Rozbal encrypts, and how to report abuse.

import { api } from '../api';
import { h, icon } from '../dom';
import { lang, preferredLang, setLang } from '../i18n';
import { backLink, footer, header, mount } from '../ui';

const SOURCE = 'https://github.com/hamacekh/unwrap';

const copy = {
  cs: {
    title: 'Jak Rozbal chrání tvůj dárek',
    lead: 'Dárek se zamkne už u toho, kdo ho posílá. K nám na server dorazí jen zamčený a klíč od něj máš jen ty.',
    howTitle: 'Jak to funguje',
    how: 'Představ si zamčenou krabici. Dárce ji zamkne u sebe v prohlížeči a klíč vloží do odkazu, za znak #. Tahle část odkazu se k nám nikdy neposílá. Na serveru tak hlídáme jen zamčenou krabici a otevřít ji nemůžeme, ani kdybychom chtěli.',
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
    careTitle: 'Na co si dát pozor',
    care: [
      'Kdo má celý odkaz a heslo, může dárek otevřít. Posílej ho jen tomu, komu patří.',
      'Dárek vydrží 90 dní a rozbalit jde nejvýš 10×. Pak zmizí.',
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
    title: 'How Rozbal protects your gift',
    lead: 'The gift is locked on the sender’s side. It reaches our server only locked, and only you hold the key.',
    howTitle: 'How it works',
    how: 'Picture a locked box. The sender locks it in their own browser and puts the key into the link, after the # sign. That part of the link is never sent to us. All we keep is the locked box, and we couldn’t open it even if we wanted to.',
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
    careTitle: 'Good to know',
    care: [
      'Anyone with the whole link and the password can open the gift. Send it only to the person it’s for.',
      'A gift lasts 90 days and can be unwrapped at most 10 times. Then it disappears.',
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

function render(): HTMLElement {
  const c = copy[lang()];
  const list = (items: string[], glyph: 'lock' | 'eye', gold: boolean) =>
    h('ul', { class: `ticks${gold ? ' gold' : ''}` }, items.map((item) => h('li', {}, icon(glyph, 18), h('span', {}, item))));
  const mail = contact.includes('@') ? `mailto:${contact}` : contact.startsWith('https://') ? contact : '';
  return h(
    'main',
    { class: 'page' },
    header(() => redraw(), backLink('/')),
    h('div', { class: 'field' }, h('h1', {}, c.title), h('p', { class: 'lead' }, c.lead)),
    h('section', { class: 'field' }, h('h2', { class: 'display' }, c.howTitle), h('p', { class: 'small' }, c.how)),
    h('section', { class: 'card' }, h('h2', {}, c.lockedTitle), list(c.locked, 'lock', true)),
    h('section', { class: 'card' }, h('h2', {}, c.seenTitle), h('p', { class: 'small' }, c.seenLead), list(c.seen, 'eye', false)),
    h(
      'section',
      { class: 'field' },
      h('h2', { class: 'display' }, c.careTitle),
      h(
        'ul',
        { class: 'bullets' },
        c.care.map((item) => h('li', {}, item)),
        h('li', {}, c.codeBefore, h('a', { href: SOURCE, rel: 'noopener noreferrer' }, c.codeLink), c.codeAfter),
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

setLang(preferredLang(), false);
const redraw = mount(render);
api
  .config()
  .then((config) => {
    contact = config.abuseContact;
    redraw();
    if (location.hash === '#zneuziti') document.getElementById('zneuziti')?.scrollIntoView();
  })
  .catch(() => undefined);
