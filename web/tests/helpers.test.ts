import { describe, expect, it } from 'vitest';
import { linkify } from '../src/linkify';
import { sniff } from '../src/sniff';

describe('linkify', () => {
  it('leaves plain text alone', () => {
    expect(linkify('Veselé Vánoce!')).toEqual([{ kind: 'text', text: 'Veselé Vánoce!' }]);
  });

  it('links a URL inside a sentence and drops the full stop', () => {
    expect(linkify('Detaily: https://example.cz/vstupenky.')).toEqual([
      { kind: 'text', text: 'Detaily: ' },
      { kind: 'link', text: 'https://example.cz/vstupenky', href: 'https://example.cz/vstupenky' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('drops a closing bracket that belongs to the sentence', () => {
    const segments = linkify('(viz https://example.cz/a)');
    expect(segments[1]).toEqual({ kind: 'link', text: 'https://example.cz/a', href: 'https://example.cz/a' });
    expect(segments[2]).toEqual({ kind: 'text', text: ')' });
  });

  it('keeps brackets that are part of the URL', () => {
    const [link] = linkify('https://cs.wikipedia.org/wiki/Kapr_(ryba)');
    expect(link).toMatchObject({ kind: 'link', text: 'https://cs.wikipedia.org/wiki/Kapr_(ryba)' });
  });

  it('links mailto addresses', () => {
    expect(linkify('mailto:ja@example.cz')[0]).toMatchObject({ kind: 'link', href: 'mailto:ja@example.cz' });
  });

  it('never links javascript: or data: URLs', () => {
    for (const text of ['javascript:alert(1)', 'data:text/html,<b>x</b>']) {
      expect(linkify(text).every((s) => s.kind === 'text')).toBe(true);
    }
  });

  it('treats HTML in the message as text', () => {
    expect(linkify('<img src=x onerror=alert(1)>')).toEqual([{ kind: 'text', text: '<img src=x onerror=alert(1)>' }]);
  });

  it('handles several links and keeps line breaks', () => {
    const segments = linkify('a https://a.cz\nb http://b.cz');
    expect(segments.filter((s) => s.kind === 'link')).toHaveLength(2);
    expect(segments.map((s) => s.text).join('')).toBe('a https://a.cz\nb http://b.cz');
  });
});

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe('sniff', () => {
  it.each([
    ['png', bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]), 'image', 'image/png'],
    ['jpeg', bytes([0xff, 0xd8, 0xff, 0xe0]), 'image', 'image/jpeg'],
    ['gif', bytes('GIF89a'), 'image', 'image/gif'],
    ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBP'), 'image', 'image/webp'],
    ['avif', bytes([0, 0, 0, 0x20], 'ftypavif'), 'image', 'image/avif'],
    ['pdf', bytes('%PDF-1.7'), 'pdf', 'application/pdf'],
    ['ogg', bytes('OggS'), 'audio', 'audio/ogg'],
    ['wav', bytes('RIFF', [0, 0, 0, 0], 'WAVE'), 'audio', 'audio/wav'],
    ['flac', bytes('fLaC'), 'audio', 'audio/flac'],
    ['m4a', bytes([0, 0, 0, 0x20], 'ftypM4A '), 'audio', 'audio/mp4'],
    ['mp3 with ID3', bytes('ID3', [4, 0]), 'audio', 'audio/mpeg'],
    ['mp3 frame', bytes([0xff, 0xfb, 0x90]), 'audio', 'audio/mpeg'],
    ['aac adts', bytes([0xff, 0xf1, 0x50]), 'audio', 'audio/aac'],
  ])('recognises %s', (_name, data, kind, mime) => {
    expect(sniff(data)).toEqual({ kind, mime });
  });

  it.each([
    ['svg', bytes('<svg xmlns="http://www.w3.org/2000/svg">')],
    ['html', bytes('<!doctype html><script>')],
    ['mp4 video', bytes([0, 0, 0, 0x20], 'ftypisom')],
    ['empty', new Uint8Array(0)],
  ])('gives no preview for %s', (_name, data) => {
    expect(sniff(data)).toEqual({ kind: 'none', mime: 'application/octet-stream' });
  });
});
