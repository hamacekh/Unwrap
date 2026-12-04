// Splits a plain-text message into text and link segments. The page renders every segment as a
// text node or an <a> built with DOM APIs, never as HTML, so nothing in a message can inject markup.
// Only http(s) and mailto URLs become links.

export type Segment = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string };

const CANDIDATE = /\b(?:https?:\/\/|mailto:)[^\s<>"]+/gi;
const TRAILING = /[.,;:!?'"»“”‚‘’]+$/;
const ALLOWED = new Set(['http:', 'https:', 'mailto:']);

function trimUrl(raw: string): string {
  let url = raw.replace(TRAILING, '');
  // Drop a closing bracket that belongs to the sentence, e.g. "(see https://example.cz)".
  while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) {
    url = url.slice(0, -1).replace(TRAILING, '');
  }
  return url;
}

function safeHref(candidate: string): string | null {
  try {
    const url = new URL(candidate);
    return ALLOWED.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function linkify(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  const pushText = (value: string) => {
    if (!value) return;
    const prev = segments[segments.length - 1];
    if (prev?.kind === 'text') prev.text += value;
    else segments.push({ kind: 'text', text: value });
  };
  for (const match of text.matchAll(CANDIDATE)) {
    const start = match.index ?? 0;
    const url = trimUrl(match[0]);
    const href = safeHref(url);
    pushText(text.slice(last, start));
    if (href) segments.push({ kind: 'link', text: url, href });
    else pushText(url);
    last = start + url.length;
  }
  pushText(text.slice(last));
  return segments;
}
