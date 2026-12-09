import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = (name: string) => readFileSync(resolve(import.meta.dirname, '..', `${name}.html`), 'utf8');

describe('search engines', () => {
  it('may index the landing page', () => {
    const page = html('index');
    expect(page).not.toMatch(/name="robots"/);
    expect(page).toMatch(/<meta name="description" content="[^"]{50,}"/);
    expect(page).toContain('<link rel="canonical" href="https://darecky.slouzi.cz/" />');
  });

  it.each(['create', 'open', 'delete', 'info'])('keep %s.html out of results', (name) => {
    expect(html(name)).toContain('<meta name="robots" content="noindex" />');
  });
});
