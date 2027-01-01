# Dárečky: notes for agents

End-to-end encrypted gift links with a timed unwrap. Live at https://darecky.slouzi.cz.
`web/` is Vite + TypeScript (all crypto runs in the browser, `web/src/crypto.ts`), `server/` is
FastAPI storing only ciphertext in a Railway bucket. README.md explains the design.

## Checks before you hand anything over

```sh
cd web && npx tsc --noEmit && npx vitest run && npx vite build
cd server && uv run pytest && uv run ruff check . && uv run ruff format --check . && uv run mypy rozbal
cd server && uv run --with playwright python ../e2e/compat.py           # old gifts, real browser
python e2e/smoke.py http://localhost:8000                               # against a running server
```

## Gifts already out there must keep opening

A gift lives 90 days and its link may sit in an inbox or on a printed card all that time, so every
version must open gifts made by earlier ones. `compat/<date>/` holds frozen real gifts (the exact
stored objects plus their links, passwords and expected contents). Rules, in full in
`compat/README.md`:

- **Never edit, regenerate or delete a set** in `compat/`. A set may go only 90 days after its
  format stopped being written, and the commit says so.
- **These count as the stored format:** key derivation and its labels, blob layout and AAD,
  `FORMAT_VERSION`, password normalization, `meta.json` fields, unwrap records, storage key names,
  expiry markers, link and delete-link formats, envelope and manifest JSON.
- **Changing any of them:** keep every existing set passing (read old and new), then freeze the new
  format: `cd web && npx vite build && cd ../server && uv run --with playwright python
  ../e2e/compat_generate.py`, and commit the new `compat/<today>/` with the change.
- **A failing compat test means old gifts would break.** Fix the code, never the fixture.
- **Internal names stay `rozbal`** (the project's first name): the key-derivation and AAD labels
  `rozbal/v1/…`, the IndexedDB database `rozbal`, the `rozbal.lang` setting and the Python package.
  The labels are stored format and the others are browser memory; only user-facing text says
  Dárečky.
- Not covered by the sets: what browsers remember in IndexedDB (`web/src/store.ts`). Changes there
  must still read records written by earlier versions.

## Other rules that are easy to break

- **CSP stays strict** (`server/rozbal/app.py`): no inline scripts or `style="…"`. Style with
  classes in `web/src/styles.css`; static SVG uses presentation attributes (`fill=`, `stroke=`).
  Build DOM with `h()` from `web/src/dom.ts`; never put gift data into `innerHTML`.
- **The server never sees plaintext or keys.** Anything new it stores or logs must not reveal gift
  contents, and it keeps no IPs or gift IDs beyond what README's "What the server sees" lists.
  Uvicorn's access log stays off.
- **No consent banner, so nothing optional in the browser.** Store something only when a feature the
  user just asked for needs it, and only until the tab closes (`sessionStorage`). Anything longer
  needs a checkbox that is empty by default, and ends when the gift expires. Describe it on
  `/info#soukromi`. No cookies, analytics or third-party requests. `e2e/smoke.py` checks that a
  visitor who only looks around leaves with nothing stored.
- **Forgetting a remembered gift** goes by the server's time or its word that the gift is gone, never
  by the device clock or a failed request (`web/src/expiry.ts`). Another tab may be writing at the same
  time: change records through `store.update`, `remember` or `forgetToken`.
- **One Uvicorn worker** on purpose: rate limits and the per-gift unwrap lock live in the process.
  Limits that must survive restarts or app sleeping live in the bucket.
- **UI copy is Czech and English**, in `web/src/i18n.ts` or the page's own `copy`. Czech names
  can't be declined, so names appear as labels ("Pro: Jana", "Dárek od" + name).
- **UI changes start in the Design canvas** ("Dárečky – design",
  https://claude.ai/artifact/4tZk7WnK2NSUhCixajtiGw) and the code follows it; keep the two in sync.
- **Git:** work on a branch and open a PR; the owner merges. Railway deploys `main` automatically.
