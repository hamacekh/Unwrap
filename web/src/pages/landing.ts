// /: what Rozbal is, in three pictures and one diagram. The form itself lives at /zabalit.

import { h, icon, type IconName } from '../dom';
import { createGift } from '../gift';
import { lang, preferredLang, setLang, t } from '../i18n';
import { footer, header, mount } from '../ui';

const CREATE = '/zabalit';

const copy = {
  cs: {
    navHow: 'Jak to funguje',
    navInfo: 'Více info',
    cta: 'Zabalit dárek',
    giftTo: 'Pro tebe',
    giftFrom: 'od Ježíška',
    giftLabel: 'Zabalený dárek s visačkou: Pro tebe, od Ježíška',
    title: 'Zabal dárek do odkazu',
    lead: 'Vstupenky, fotky nebo vzkaz pošleš jako jeden odkaz. Obdarovaný ho rozbalí v prohlížeči, až nastane čas, který vybereš. Třeba na Štědrý večer.',
    free: 'Zdarma a bez registrace',
    howTitle: 'Jak to funguje',
    steps: [
      {
        title: 'Zabal',
        text: 'Napiš vzkaz a přilož soubory, třeba vstupenky nebo fotky. Nastav, odkdy půjde dárek rozbalit.',
      },
      { title: 'Pošli odkaz', text: 'Odkaz pošli zprávou, nebo vytiskni QR kód a dej ho do přáníčka.' },
      {
        title: 'Rozbal',
        text: 'Obdarovaný otevře odkaz v prohlížeči, bez přihlašování a bez aplikace. Rozbalit ho půjde od chvíle, kterou zvolíš.',
      },
    ],
    when: '24. 12. 18:00',
    openLabel: 'Otevřený dárek',
    lockTitle: 'Dovnitř uvidí jen obdarovaný',
    lockLead: 'Dárek se zamkne už ve tvém prohlížeči. Klíč je schovaný v odkazu a na server se nikdy nedostane.',
    nodes: [
      ['Ty', 'zamkneš dárek ve svém prohlížeči'],
      ['Server', 'drží jen zamčená data, klíč nemá'],
      ['Obdarovaný', 'odemkne dárek klíčem z odkazu'],
    ],
    locked: 'zamčeno',
    key: ['klíč', 'v odkazu'],
    password: 'Můžeš přidat i heslo. Pak dárek otevře jen ten, kdo má odkaz i heslo.',
    more: 'Jak přesně to funguje',
    factsTitle: 'Dobré vědět',
    facts: ['Až 5 souborů, dohromady 25 MB', 'Dárek vydrží 3 měsíce, pak se sám smaže', 'Žádné účty, reklamy ani sledování'],
    ctaTitle: 'Máš co zabalit?',
  },
  en: {
    navHow: 'How it works',
    navInfo: 'More info',
    cta: 'Wrap a gift',
    giftTo: 'For you',
    giftFrom: 'from Santa',
    giftLabel: 'A wrapped gift with a tag: For you, from Santa',
    title: 'Wrap a gift in a link',
    lead: 'Send tickets, photos or a message as one link. The recipient unwraps it in the browser when the time you pick comes. On Christmas Eve, for example.',
    free: 'Free, no sign-up',
    howTitle: 'How it works',
    steps: [
      { title: 'Wrap', text: 'Write a message and add files, like tickets or photos. Choose when the gift can be unwrapped.' },
      { title: 'Send the link', text: 'Send the link in a message, or print the QR code and put it in a card.' },
      {
        title: 'Unwrap',
        text: 'The recipient opens the link in a browser, with no account and no app. It unwraps from the moment you chose.',
      },
    ],
    when: 'Dec 24, 6 pm',
    openLabel: 'An open gift',
    lockTitle: 'Only the recipient can look inside',
    lockLead: 'The gift is locked in your browser. The key is hidden in the link and never reaches the server.',
    nodes: [
      ['You', 'lock the gift in your browser'],
      ['Server', 'holds only locked data, never the key'],
      ['Recipient', 'unlocks it with the key from the link'],
    ],
    locked: 'locked',
    key: ['key', 'in the link'],
    password: 'You can add a password too. Then only someone with both the link and the password can open the gift.',
    more: 'How it works in detail',
    factsTitle: 'Good to know',
    facts: ['Up to 5 files, 25 MB in total', 'A gift lasts 3 months, then deletes itself', 'No accounts, ads or tracking'],
    ctaTitle: 'Got something to wrap?',
  },
};

// Static illustrations, drawn with presentation attributes only (the CSP allows no inline styles).
const PACK_ART = `
<g transform="rotate(-9 66 52)">
<rect x="34" y="16" width="64" height="74" rx="6" fill="#f6f1e7"/>
<g stroke="#8fa59a" stroke-width="3" stroke-linecap="round"><line x1="44" y1="32" x2="88" y2="32"/><line x1="44" y1="44" x2="84" y2="44"/><line x1="44" y1="56" x2="76" y2="56"/></g>
<path d="M66 72 C62 66 54 70 58 76 L66 82 L74 76 C78 70 70 66 66 72 Z" fill="#c62f3b"/>
</g>
<g transform="rotate(11 134 48)">
<path d="M100 26 H164 A4 4 0 0 1 168 30 V41 A7 7 0 0 0 168 55 V66 A4 4 0 0 1 164 70 H100 A4 4 0 0 1 96 66 V55 A7 7 0 0 0 96 41 V30 A4 4 0 0 1 100 26 Z" fill="#f2b84b"/>
<line x1="146" y1="31" x2="146" y2="65" stroke="#12302a" stroke-width="2" stroke-dasharray="3 4" opacity="0.45"/>
<g stroke="#12302a" stroke-width="3" stroke-linecap="round" opacity="0.5"><line x1="108" y1="40" x2="136" y2="40"/><line x1="108" y1="52" x2="130" y2="52"/></g>
</g>
<path d="M58 100 L38 88 L66 90 Z" fill="#a8763f"/>
<path d="M142 100 L162 88 L134 90 Z" fill="#a8763f"/>
<rect x="56" y="98" width="88" height="38" rx="4" fill="#c8935a"/>
<rect x="56" y="98" width="88" height="7" fill="#000" opacity="0.14"/>
<line x1="100" y1="98" x2="100" y2="136" stroke="#c62f3b" stroke-width="5"/>
<line x1="100" y1="98" x2="100" y2="136" stroke="#fbf7ee" stroke-width="5" stroke-dasharray="5 5"/>`;

const SEND_ART = `
<rect x="10" y="20" width="124" height="70" rx="16" fill="#f6f1e7"/>
<path d="M28 88 L22 106 L46 89 Z" fill="#f6f1e7"/>
<line x1="26" y1="38" x2="92" y2="38" stroke="#8fa59a" stroke-width="3" stroke-linecap="round"/>
<rect x="22" y="52" width="100" height="24" rx="12" fill="#12302a"/>
<g fill="none" stroke="#f2b84b" stroke-width="2" stroke-linecap="round"><path d="M36 61 L38 59 A3 3 0 0 1 42 63 L40 65"/><path d="M36 67 L34 69 A3 3 0 0 1 30 65 L32 63"/><line x1="34" y1="66" x2="38" y2="62"/></g>
<line x1="50" y1="64" x2="110" y2="64" stroke="#f2b84b" stroke-width="3" stroke-linecap="round"/>
<g transform="rotate(7 158 96)">
<rect x="124" y="58" width="68" height="76" rx="6" fill="#fbf7ee"/>
<g fill="none" stroke="#12302a" stroke-width="3"><rect x="133" y="67" width="14" height="14"/><rect x="169" y="67" width="14" height="14"/><rect x="133" y="103" width="14" height="14"/></g>
<g fill="#12302a"><rect x="138" y="72" width="4" height="4"/><rect x="174" y="72" width="4" height="4"/><rect x="138" y="108" width="4" height="4"/>
<rect x="154" y="67" width="5" height="5"/><rect x="154" y="77" width="5" height="5"/><rect x="160" y="85" width="5" height="5"/>
<rect x="135" y="88" width="5" height="5"/><rect x="147" y="92" width="5" height="5"/><rect x="170" y="90" width="5" height="5"/>
<rect x="177" y="98" width="5" height="5"/><rect x="157" y="103" width="5" height="5"/><rect x="165" y="110" width="5" height="5"/>
<rect x="177" y="112" width="5" height="5"/><rect x="152" y="115" width="5" height="5"/></g>
</g>`;

/** Our own static markup only; nothing here comes from a gift. */
function art(markup: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 200 140');
  svg.setAttribute('width', '200');
  svg.setAttribute('height', '140');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'step-art');
  svg.innerHTML = markup;
  return svg;
}

function render(): HTMLElement {
  const c = copy[lang()];
  const ctaLink = (extra = '') => h('a', { class: `btn ${extra}`.trim(), href: CREATE }, c.cta);

  const hero = h(
    'section',
    { class: 'hero', 'aria-labelledby': 'hero-title' },
    createGift({ toLine: c.giftTo, fromLine: c.giftFrom, label: c.giftLabel }).element,
    h(
      'div',
      { class: 'hero-text' },
      h('h1', { id: 'hero-title' }, c.title),
      h('p', { class: 'lead' }, c.lead),
      h(
        'div',
        { class: 'hero-actions' },
        ctaLink(),
        h('a', { class: 'btn-outline wide-only', href: '#jak' }, c.navHow),
      ),
      h('span', { class: 'small muted' }, c.free),
    ),
  );

  const stepArt = [
    art(PACK_ART),
    art(SEND_ART),
    h(
      'div',
      { class: 'step-gift' },
      createGift({ state: 'open', label: c.openLabel }).element,
      h('span', { class: 'time-pill' }, icon('clock', 16, 'gold'), c.when),
    ),
  ];
  const steps: HTMLElement[] = [];
  c.steps.forEach((step, i) => {
    if (i > 0) steps.push(h('li', { class: 'step-sep', 'aria-hidden': 'true' }, icon('next', 26)));
    steps.push(
      h(
        'li',
        { class: 'step' },
        stepArt[i],
        h('h3', {}, h('span', { class: 'step-num', 'aria-hidden': 'true' }, String(i + 1)), step.title),
        h('p', {}, step.text),
      ),
    );
  });

  const nodeIcons: IconName[] = ['laptop', 'server', 'phone'];
  const flowItems: HTMLElement[] = [];
  c.nodes.forEach(([who, what], i) => {
    if (i > 0) {
      flowItems.push(
        h('li', { class: 'flow-link', 'aria-hidden': 'true' }, h('span', { class: 'flow-arrow' }), h('span', { class: 'flow-label' }, c.locked)),
      );
    }
    flowItems.push(h('li', { class: 'flow-node' }, icon(nodeIcons[i]!, 28), h('span', {}, h('b', {}, who), h('br'), what)));
  });

  const factIcons: IconName[] = ['clip', 'calendar', 'shield'];

  return h(
    'main',
    { class: 'page wide landing' },
    h(
      'div',
      { class: 'landing-top' },
      header(() => redraw(), undefined, [
        h('a', { class: 'nav-link wide-only', href: '#jak' }, c.navHow),
        h('a', { class: 'nav-link wide-only', href: '/info' }, c.navInfo),
        h('a', { class: 'nav-cta wide-only', href: CREATE }, c.cta),
      ]),
      hero,
    ),
    h(
      'section',
      { id: 'jak', class: 'landing-section', 'aria-labelledby': 'how-title' },
      h('h2', { id: 'how-title', class: 'section-title' }, c.howTitle),
      h('ol', { class: 'steps' }, steps),
    ),
    h(
      'section',
      { class: 'landing-section center', 'aria-labelledby': 'lock-title' },
      h('h2', { id: 'lock-title', class: 'section-title' }, c.lockTitle),
      h('p', { class: 'lead narrow' }, c.lockLead),
      h(
        'div',
        { class: 'flow' },
        h(
          'div',
          { class: 'keypath', 'aria-hidden': 'true' },
          h('span', { class: 'keybadge' }, icon('key', 18, 'gold'), h('span', {}, h('span', {}, c.key[0]), ' ', h('span', {}, c.key[1]))),
        ),
        h('ol', { class: 'flow-nodes' }, flowItems),
      ),
      h('p', { class: 'small narrow' }, c.password),
      h('a', { class: 'text-link', href: '/info' }, c.more),
    ),
    h(
      'section',
      { class: 'landing-section', 'aria-labelledby': 'facts-title' },
      h('h2', { id: 'facts-title', class: 'section-title' }, c.factsTitle),
      h(
        'ul',
        { class: 'facts' },
        c.facts.map((fact, i) => h('li', {}, icon(factIcons[i]!, 26, 'gold'), h('span', {}, fact))),
      ),
    ),
    h(
      'section',
      { class: 'cta-band', 'aria-labelledby': 'cta-title' },
      h(
        'div',
        { class: 'cta-band-title' },
        createGift({ toLine: c.giftTo, fromLine: c.giftFrom, label: c.giftLabel }).element,
        h('h2', { id: 'cta-title', class: 'section-title' }, c.ctaTitle),
      ),
      ctaLink(),
    ),
    footer({ source: true }),
  );
}

setLang(preferredLang(), false);
const redraw = mount(render, () => `${t('brand')} – ${copy[lang()].title}`);
