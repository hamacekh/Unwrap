// Picks a file's preview type from its first bytes. The sender's declared type and the file name
// are never trusted for this: anything not recognised here is download-only, SVG and HTML included.

export type PreviewKind = 'image' | 'pdf' | 'audio' | 'none';

export interface Sniffed {
  kind: PreviewKind;
  mime: string;
}

const NONE: Sniffed = { kind: 'none', mime: 'application/octet-stream' };

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}

export function sniff(bytes: Uint8Array): Sniffed {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 'PNG') && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a)
    return { kind: 'image', mime: 'image/png' };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', mime: 'image/jpeg' };
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return { kind: 'image', mime: 'image/gif' };
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return { kind: 'image', mime: 'image/webp' };
  if (ascii(b, 4, 'ftyp') && (ascii(b, 8, 'avif') || ascii(b, 8, 'avis'))) return { kind: 'image', mime: 'image/avif' };
  if (ascii(b, 0, '%PDF-')) return { kind: 'pdf', mime: 'application/pdf' };
  if (ascii(b, 0, 'OggS')) return { kind: 'audio', mime: 'audio/ogg' };
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return { kind: 'audio', mime: 'audio/wav' };
  if (ascii(b, 0, 'fLaC')) return { kind: 'audio', mime: 'audio/flac' };
  if (ascii(b, 4, 'ftyp') && (ascii(b, 8, 'M4A ') || ascii(b, 8, 'M4B '))) return { kind: 'audio', mime: 'audio/mp4' };
  if (ascii(b, 0, 'ID3')) return { kind: 'audio', mime: 'audio/mpeg' };
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { kind: 'audio', mime: 'audio/aac' };
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return { kind: 'audio', mime: 'audio/mpeg' };
  return NONE;
}
