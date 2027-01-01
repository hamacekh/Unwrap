export type Lang = 'cs' | 'en';

const LANG_KEY = 'rozbal.lang';

function plural(lang: Lang, n: number, forms: Record<string, string>): string {
  const rule = new Intl.PluralRules(lang).select(n);
  return (forms[rule] ?? forms.other).replace('{n}', String(n));
}

function fmt(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));
}

const cs = {
  brand: 'Dárečky',
  switchLang: 'EN',
  switchLangLabel: 'Switch to English',
  footerEncrypted: 'Šifrováno ve tvém prohlížeči',
  footerInfo: 'Více info',
  footerPrivacy: 'Soukromí',
  footerAbuse: 'Nahlásit zneužití',
  footerSource: 'Zdrojový kód',
  back: 'Zpět',

  lockedTitle: 'Tvůj dárek už čeká',
  lockedWhen: 'Rozbalit ho můžeš {date}.',
  lockedHint: 'Až nastane čas, otevři tenhle odkaz znovu.',
  readyTitle: 'Je čas rozbalit dárek',
  unwrap: 'Rozbalit',
  remember: 'Zapamatovat si dárek v tomhle prohlížeči',
  rememberOpenedFailed: 'Prohlížeč si dárek nezapamatoval. Další rozbalení se započítá.',
  rememberOwnFailed: 'Prohlížeč si dárek nezapamatoval. Ulož si oba odkazy, než stránku zavřeš.',
  rememberOpened: 'Dokud nevyprší, otevře se ti rovnou. Jinak si ho prohlížeč pamatuje jen do zavření panelu a další rozbalení se započítá.',
  passwordTitle: 'Dárek je zamčený heslem',
  password: 'Heslo',
  passwordWrong: 'Tohle heslo nesedí. Zkus to znovu, nic se tím nespotřebuje.',
  hintFromSender: 'Nápověda od dárce:',
  skip: 'Přeskočit',
  giftFrom: 'Dárek od',
  forLine: 'Pro: {name}',
  aGiftForYou: 'Dárek pro tebe',
  tagTo: 'Pro: {name}',
  tagFrom: 'Od: {name}',
  giftWrapped: 'Zabalený dárek',
  giftOpen: 'Otevřený dárek',
  message: 'Vzkaz',
  download: 'Stáhnout',
  pageOf: 'Strana {i} ze {n}',
  prevPage: 'Předchozí strana',
  nextPage: 'Další strana',
  expiresNote: 'Dárek zmizí {date}.',
  expiresNoteFiles: 'Dárek zmizí {date}. Soubory si do té doby stáhni.',
  kindImage: 'Obrázek',
  kindPdf: 'PDF',
  kindAudio: 'Zvuk',
  kindFile: 'Soubor',
  imagePreview: 'Náhled obrázku',
  pdfPreview: 'Náhled PDF',

  incompleteTitle: 'Odkaz je neúplný',
  incompleteBody:
    'Chybí mu konec za znakem #, ve kterém je klíč k dárku. Zkopíruj celý odkaz znovu, nebo popros dárce, ať ti ho pošle ještě jednou.',
  goneTitle: 'Dárek tu už není',
  goneBody: 'Buď vypršel, protože dárky vydrží 90 dní, nebo ho dárce smazal. Pokud ti ho chtěl poslat znovu, požádej ho o nový odkaz.',
  limitTitle: 'Dárek už byl rozbalen {n}×',
  limitBody: 'Víc rozbalení tenhle dárek nedovolí. Pokud je pro tebe, popros dárce o nový odkaz.',
  brokenTitle: 'Dárek nejde otevřít',
  brokenBody: 'Odkaz je možná poškozený. Zkopíruj celý odkaz znovu.',
  genericError: 'Něco se pokazilo. Zkus to prosím znovu.',
  rateLimited: 'Moc pokusů najednou. Zkus to prosím za chvíli.',
  downloadLimit: 'Tenhle soubor už se stáhl příliš mnohokrát.',

  ownerTitle: 'Tohle je tvůj dárek',
  ownerBody: 'U tebe se otevření nepočítá. Odkaz pošli tomu, komu dárek patří.',
  unwrappedCount: 'Rozbaleno {u}× z {max}',
  unlocks: 'Odemkne se',
  unlocksNow: 'hned',
  expires: 'Vyprší',
  copyLink: 'Kopírovat odkaz',
  copied: 'Zkopírováno',
  playUnwrap: 'Přehrát rozbalení',
  deleteGift: 'Smazat dárek',

  createTitle: 'Zabal dárek',
  createLead: 'Napiš vzkaz, přilož soubory a pošli odkaz.',
  to: 'Pro',
  fromLabel: 'Od',
  toPlaceholder: 'Jméno',
  fromPlaceholder: 'Tvoje jméno',
  tagNote: 'Napíšou se na visačku dárku. Obojí je nepovinné.',
  messagePlaceholder: 'Co chceš obdarovanému napsat?',
  files: 'Soubory',
  addFiles: 'Přidat soubory',
  filesHint: 'Vstupenky, fotky, hudba nebo cokoli jiného',
  remove: 'Odebrat {name}',
  capacity: '{used} z {max} · nejvýš {n} souborů',
  when: 'Kdy půjde rozbalit',
  now: 'Hned',
  atTime: 'Od data a času',
  christmasPreset: 'Štědrý večer · 24. 12. v 18:00',
  date: 'Datum',
  time: 'Čas',
  optional: '· nepovinné',
  passwordPlaceholder: 'Bez hesla stačí odkaz',
  hint: 'Nápověda k heslu',
  hintPlaceholder: 'Např. kde jsme se poprvé potkali',
  recipientLang: 'Jazyk pro obdarovaného',
  wrap: 'Zabalit dárek',
  rememberOwn: 'Když si odkaz otevřeš, uvidíš, kolikrát byl dárek rozbalen, a tvoje otevření se nezapočítá. Platí, dokud dárek nevyprší.',
  needContent: 'Napiš vzkaz nebo přilož aspoň jeden soubor.',
  tooManyFiles: 'Přiložit jde nejvýš {n} souborů.',
  tooLarge: 'Soubory jsou dohromady větší než {max}.',
  unlockPast: 'Zvol čas v budoucnosti.',
  unlockTooLate: 'Rozbalení jde nastavit nejvýš {days} dní dopředu.',
  createRateLimited: 'Z tvého připojení teď vzniklo hodně dárků. Zkus to prosím později.',
  dailyCap: 'Dnes už vzniklo hodně dárků. Zkus to prosím zítra.',
  storageFull: 'Úložiště je teď plné. Zkus to prosím později.',
  packing: 'Balím dárek…',
  locking: 'Zamykám dárek',
  sending: 'Odesílám',
  keepOpen: 'Nech stránku otevřenou, za chvilku je hotovo.',
  createdTitle: 'Dárek je zabalený',
  createdLeadNow: 'Pošli odkaz tomu, komu patří.',
  createdLeadAt: 'Pošli odkaz tomu, komu patří. Rozbalit ho půjde {date}.',
  giftLink: 'Odkaz na dárek',
  share: 'Sdílet',
  rememberPassword: 'Nezapomeň obdarovanému říct heslo.',
  qrTitle: 'QR kód do přání',
  qrHint: 'Vytiskni ho a vlož do přání nebo na visačku.',
  qrDownload: 'Stáhnout QR kód',
  qrAlt: 'QR kód s odkazem na dárek',
  deleteLinkTitle: 'Odkaz pro smazání',
  deleteLinkBody: 'Schovej si ho. Přes něj můžeš dárek kdykoli smazat a uvidíš, kolikrát byl rozbalen.',
  copyDeleteLink: 'Kopírovat odkaz pro smazání',
  lastsUntil: 'Dárek vydrží do {date}.',

  deleteTitle: 'Smazat dárek',
  deleteLead: 'Dárek zmizí a odkaz na něj přestane fungovat. Tohle nejde vrátit.',
  deleteConfirm: 'Smazat dárek',
  deleted: 'Dárek je smazaný.',
  deleteBadLink: 'Odkaz pro smazání je neúplný.',
  deleteForbidden: 'Tímhle odkazem dárek smazat nejde.',
  goToCreate: 'Zabalit nový dárek',
};

export type Strings = typeof cs;

const en: Strings = {
  brand: 'Dárečky',
  switchLang: 'CS',
  switchLangLabel: 'Přepnout do češtiny',
  footerEncrypted: 'Encrypted in your browser',
  footerInfo: 'More info',
  footerPrivacy: 'Privacy',
  footerAbuse: 'Report abuse',
  footerSource: 'Source code',
  back: 'Back',

  lockedTitle: 'Your gift is waiting',
  lockedWhen: 'You can unwrap it {date}.',
  lockedHint: 'When the time comes, open this link again.',
  readyTitle: 'Time to unwrap your gift',
  unwrap: 'Unwrap',
  remember: 'Remember this gift in this browser',
  rememberOpenedFailed: 'Your browser doesn’t remember the gift. Unwrapping it again will count.',
  rememberOwnFailed: 'Your browser doesn’t remember the gift. Save both links before you close the page.',
  rememberOpened: 'Until it expires, it opens right away. Otherwise your browser remembers it only until you close the tab, and unwrapping it again counts.',
  passwordTitle: 'This gift is locked with a password',
  password: 'Password',
  passwordWrong: "That password doesn't match. Try again, it doesn't use anything up.",
  hintFromSender: 'Hint from the sender:',
  skip: 'Skip',
  giftFrom: 'A gift from',
  forLine: 'For: {name}',
  aGiftForYou: 'A gift for you',
  tagTo: 'To: {name}',
  tagFrom: 'From: {name}',
  giftWrapped: 'A wrapped gift',
  giftOpen: 'An opened gift',
  message: 'Message',
  download: 'Download',
  pageOf: 'Page {i} of {n}',
  prevPage: 'Previous page',
  nextPage: 'Next page',
  expiresNote: 'This gift disappears on {date}.',
  expiresNoteFiles: 'This gift disappears on {date}. Download the files before then.',
  kindImage: 'Image',
  kindPdf: 'PDF',
  kindAudio: 'Audio',
  kindFile: 'File',
  imagePreview: 'Image preview',
  pdfPreview: 'PDF preview',

  incompleteTitle: 'This link is incomplete',
  incompleteBody:
    'It is missing the part after the # sign, which holds the key to the gift. Copy the whole link again, or ask the sender to send it once more.',
  goneTitle: 'This gift is gone',
  goneBody:
    'Either it expired, since gifts last 90 days, or the sender deleted it. If they meant to send it again, ask them for a new link.',
  limitTitle: 'This gift has been unwrapped {n} times',
  limitBody: "It can't be unwrapped again. If it's for you, ask the sender for a new link.",
  brokenTitle: "This gift can't be opened",
  brokenBody: 'The link may be damaged. Copy the whole link again.',
  genericError: 'Something went wrong. Please try again.',
  rateLimited: 'Too many attempts at once. Please try again in a while.',
  downloadLimit: 'This file has been downloaded too many times.',

  ownerTitle: 'This is your gift',
  ownerBody: "Opening it here doesn't count. Send the link to the person it's for.",
  unwrappedCount: 'Unwrapped {u} of {max} times',
  unlocks: 'Unlocks',
  unlocksNow: 'right away',
  expires: 'Expires',
  copyLink: 'Copy link',
  copied: 'Copied',
  playUnwrap: 'Play the unwrapping',
  deleteGift: 'Delete gift',

  createTitle: 'Wrap a gift',
  createLead: 'Write a message, add files and send the link.',
  to: 'To',
  fromLabel: 'From',
  toPlaceholder: 'Name',
  fromPlaceholder: 'Your name',
  tagNote: 'They go on the gift tag. Both are optional.',
  messagePlaceholder: 'What would you like to say?',
  files: 'Files',
  addFiles: 'Add files',
  filesHint: 'Tickets, photos, music or anything else',
  remove: 'Remove {name}',
  capacity: '{used} of {max} · up to {n} files',
  when: 'When it can be unwrapped',
  now: 'Right away',
  atTime: 'From a date and time',
  christmasPreset: 'Christmas Eve · 24 Dec, 6 pm',
  date: 'Date',
  time: 'Time',
  optional: '· optional',
  passwordPlaceholder: 'Without a password, the link is enough',
  hint: 'Password hint',
  hintPlaceholder: 'E.g. where we first met',
  recipientLang: "Recipient's language",
  wrap: 'Wrap the gift',
  rememberOwn: 'When you open the link yourself, you see how often the gift was unwrapped, and it doesn’t count. Lasts until the gift expires.',
  needContent: 'Write a message or add at least one file.',
  tooManyFiles: 'You can add at most {n} files.',
  tooLarge: 'The files add up to more than {max}.',
  unlockPast: 'Pick a time in the future.',
  unlockTooLate: 'Unwrapping can be set at most {days} days ahead.',
  createRateLimited: 'Many gifts were just created from your connection. Please try again later.',
  dailyCap: 'Many gifts were created today. Please try again tomorrow.',
  storageFull: 'Storage is full right now. Please try again later.',
  packing: 'Wrapping your gift…',
  locking: 'Locking the gift',
  sending: 'Sending',
  keepOpen: 'Keep this page open, it only takes a moment.',
  createdTitle: 'Your gift is wrapped',
  createdLeadNow: "Send the link to the person it's for.",
  createdLeadAt: "Send the link to the person it's for. It can be unwrapped {date}.",
  giftLink: 'Gift link',
  share: 'Share',
  rememberPassword: "Don't forget to tell them the password.",
  qrTitle: 'QR code for a card',
  qrHint: 'Print it and put it in a card or on a gift tag.',
  qrDownload: 'Download QR code',
  qrAlt: 'QR code with the gift link',
  deleteLinkTitle: 'Delete link',
  deleteLinkBody: 'Keep it safe. With it you can delete the gift at any time and see how often it was unwrapped.',
  copyDeleteLink: 'Copy delete link',
  lastsUntil: 'The gift lasts until {date}.',

  deleteTitle: 'Delete gift',
  deleteLead: 'The gift will disappear and its link will stop working. This cannot be undone.',
  deleteConfirm: 'Delete gift',
  deleted: 'The gift is deleted.',
  deleteBadLink: 'This delete link is incomplete.',
  deleteForbidden: "This link can't delete the gift.",
  goToCreate: 'Wrap a new gift',
};

const dictionaries: Record<Lang, Strings> = { cs, en };

let current: Lang = 'cs';

export function setLang(lang: Lang, remember = true): void {
  current = lang;
  document.documentElement.lang = lang;
  if (remember) {
    try {
      sessionStorage.setItem(LANG_KEY, lang);
    } catch {
      // Storage can be unavailable (private mode); the choice then lasts for this page only.
    }
  }
}

export function lang(): Lang {
  return current;
}

export function preferredLang(): Lang {
  try {
    localStorage.removeItem(LANG_KEY); // earlier versions kept the choice for good
    const saved = sessionStorage.getItem(LANG_KEY);
    if (saved === 'cs' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  return navigator.language.toLowerCase().startsWith('cs') || navigator.language.toLowerCase().startsWith('sk') ? 'cs' : 'en';
}

export function t(key: keyof Strings, vars: Record<string, string | number> = {}): string {
  return fmt(dictionaries[current][key], vars);
}

export function filesCount(n: number): string {
  return current === 'cs'
    ? plural('cs', n, { one: 'V dárku je {n} soubor', few: 'V dárku jsou {n} soubory', other: 'V dárku je {n} souborů' })
    : plural('en', n, { one: 'The gift holds {n} file', other: 'The gift holds {n} files' });
}

/** "90 dní" / "90 days" */
export function daysText(n: number): string {
  return current === 'cs'
    ? plural('cs', n, { one: '{n} den', few: '{n} dny', other: '{n} dní' })
    : plural('en', n, { one: '{n} day', other: '{n} days' });
}

export function nearLimit(left: number): string {
  if (current === 'cs') return `Dárek jde rozbalit už jen ${left}×. Otevři ho tam, kde si ho chceš nechat.`;
  return left === 1
    ? 'This gift can be unwrapped only once more. Open it where you want to keep it.'
    : `This gift can be unwrapped only ${left} more times. Open it where you want to keep it.`;
}

export function countdownUnits(days: number, hours: number, minutes: number): [string, string, string] {
  if (current === 'cs') {
    return [
      plural('cs', days, { one: 'den', few: 'dny', other: 'dní' }),
      plural('cs', hours, { one: 'hodina', few: 'hodiny', other: 'hodin' }),
      plural('cs', minutes, { one: 'minuta', few: 'minuty', other: 'minut' }),
    ];
  }
  return [days === 1 ? 'day' : 'days', hours === 1 ? 'hour' : 'hours', minutes === 1 ? 'minute' : 'minutes'];
}

/** "24. prosince v 18:00" / "24 December at 18:00" (no year when it's this year). */
export function formatMoment(iso: string): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(current === 'cs' ? 'cs-CZ' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: sameYear ? undefined : 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDay(iso: string): string {
  return new Intl.DateTimeFormat(current === 'cs' ? 'cs-CZ' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

export function formatBytes(bytes: number): string {
  const locale = current === 'cs' ? 'cs-CZ' : 'en-GB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(bytes / 1024)} kB`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`;
}
