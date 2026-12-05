# Frozen gifts: backward compatibility

A gift lives for 90 days, and its link may sit in someone's inbox or on a printed card the whole
time. Every version we deploy in that window must still open it. These sets make that testable.

## What a set is

`compat/<date>/` holds gifts made by the version of that date:

- `bucket/` has the exact objects that version's server stored: `gifts/<id>/meta.json`, the sealed
  `envelope.bin`, `manifest.bin` and `file-<n>.bin`, unwrap records under `gifts/<id>/unwraps/`,
  and the `expiry/<day>/<id>` markers.
- `gifts.json` has, per gift, the original link and delete link, the password, the unwrap proof the
  browser sent, the times, and what the gift must contain (names, message, file hashes). The
  `opened` gift was unwrapped once and had a file downloaded, so its unwrap token and download count
  are frozen too.

The gifts were made through the real pages in a real browser, against the real app with in-memory
storage (`e2e/compat_generate.py`). They never existed anywhere else, so the links, passwords and
tokens in these files are test data.

## What the tests check

| Level | Test | Checks |
| --- | --- | --- |
| Encryption | `web/tests/compat.test.ts` | Today's `crypto.ts` derives the same unwrap proof from the old link and password (typed composed or decomposed), and decrypts the old envelope, manifest and files to exactly what was put in. |
| Server | `server/tests/test_compat.py` | Today's server reads the old `meta.json`, refuses to unwrap before the old unlock time, accepts the old proof, serves the stored bytes, counts the old unwrap record, honours the old unwrap token and its download count, deletes with the old delete link, and cleans up by the old expiry markers. |
| Whole path | `e2e/compat.py` | Today's pages in Chromium follow the old link: countdown, password, unwrap, message, every file downloaded and compared byte for byte, then the old delete link. Fails on any console error. |

The server and browser tests pin the server's clock to when each gift was made, so the sets don't
"expire" as real time passes.

```sh
cd web && npx vitest run tests/compat.test.ts && npx vite build
cd ../server && uv run pytest tests/test_compat.py
uv run --with playwright python ../e2e/compat.py
```

CI runs all three on every push.

## Rules

- **Never edit or regenerate a set.** It stands for gifts people already hold.
- **Changing what's stored or how it's sealed** (key derivation, blob layout, `meta.json`, unwrap
  records, link format, envelope or manifest JSON) means: keep every existing set passing, then
  freeze the new format too:

  ```sh
  cd web && npx vite build
  cd ../server && uv run --with playwright python ../e2e/compat_generate.py
  ```

  This writes `compat/<today>/`; commit it with the change.
- A set may go only once no live gift can still have its format: 90 days after the last deploy that
  wrote it. Say so in the commit.

## Not covered

What a browser remembers about gifts it already opened (IndexedDB: the recipient's unwrap token and
key, the sender's delete link) is not frozen here: those keys can't be exported from a browser.
A change to those records needs its own care, so a browser that opened a gift under an older version
can still reopen it.
