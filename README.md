# Dárečky

Send a message and files as a gift link that can be unwrapped from a chosen time, for example on Christmas Eve. Everything is encrypted in the sender's browser; the server only ever stores ciphertext and deletes it after 90 days.

Running at **https://darecky.slouzi.cz**.

- No accounts, no ads, no trackers, no third-party requests.
- Czech and English.
- Up to 5 files (25 MB in total) and a message per gift. Images, PDFs and audio are previewed in the page.
- A gift can be unwrapped at most 10 times. Reloading it in the same tab is free, and so is reopening it later in a browser where the recipient ticked “Remember this gift”.

## How the encryption works

The sender's browser makes a random 128-bit link secret and puts it after the `#` in the gift link. Browsers never send that part of a URL to a server. From it (and an optional password) the browser derives the keys:

```
pwKey       = PBKDF2-SHA256(NFC(password), salt, 600 000 iterations)   -- empty without a password
envelopeKey = HKDF-SHA256(linkSecret,          salt, "rozbal/v1/envelope")
contentKey  = HKDF-SHA256(linkSecret || pwKey, salt, "rozbal/v1/content")
unwrapProof = HKDF-SHA256(linkSecret || pwKey, salt, "rozbal/v1/unwrap-proof")
```

- The **envelope** (To, From, password hint, recipient language) is readable with the link alone, so the locked page can say who the gift is from.
- The **manifest** (message, file names and sizes) and the **files** need the content key.
- Every blob is AES-256-GCM with a random IV and the blob's name as additional data, so blobs can't be swapped.
- To unwrap, the browser sends `unwrapProof`; the server compares it with the SHA-256 it stored. A wrong password is rejected before anything is counted, and since the encrypted content is served only after a valid proof, a password can only be guessed online, against the rate limit.

**What the server sees:** gift ID, blob sizes, file count, unlock time, expiry, whether a password is set, the salt, hashes of the proof and tokens, unwrap times and download counts per token, and client IPs for rate limiting (in memory only). For the operator's overview it also keeps daily totals (gifts created, unwraps, downloads, deletions), with no IDs or IPs in them.

The app writes no access log and keeps no IPs. The hosting platform's edge (Railway) keeps its own HTTP logs, including request paths (which contain gift IDs, never keys) and client IPs, for its retention period.

**What the browser stores, and why there is no consent banner:** no cookies, nothing for tracking or statistics, and nothing at all for someone who only looks around. Until the tab closes, `sessionStorage` holds the language (if switched) and the unwrap token of a gift opened in that tab, so a reload doesn't count again; with a password, the page asks for it again, because the key is never stored there. Only if the user ticks “Remember this gift in this browser”, which is off by default, one record goes to IndexedDB (`web/src/store.ts`) and is removed once the gift has expired by the server's time; the device clock is never used. `/info#soukromi` describes all of it, with a button that deletes it, in all open tabs.

**Threat model, honestly:** this is a web app, so you trust the server to deliver the published JavaScript. Whoever controls a deployment could ship code that leaks keys. The code is public so that it can be checked. The unlock time is enforced by the server, not by cryptography.

## Layout

```
server/   FastAPI app (Python 3.12+, uv): API, bucket storage, limits, cleanup
web/      Vite + TypeScript pages: landing (/), create (/zabalit), open (/g/<id>), delete, info; crypto in web/src/crypto.ts
e2e/      End-to-end smoke test (Playwright, Python)
```

## Running locally

```sh
cd web && npm ci && npx vite build && cd ..
cd server && uv sync && STATIC_DIR=../web/dist uv run uvicorn rozbal.main:app --port 8000
```

Without `BUCKET` set, the server keeps everything in memory. For page development, run `npx vite` in `web/` alongside the server; it proxies `/api` to port 8000.

## Tests

```sh
cd web && npm test && npm run typecheck
cd server && uv run pytest && uv run ruff check . && uv run mypy rozbal
python e2e/smoke.py http://localhost:8000            # PW_CHANNEL=chrome to use an installed Chrome
```

### Backward compatibility

Gifts made by every earlier version must keep opening for their 90 days. `compat/` holds frozen
gifts: the exact objects an earlier server stored, with their links and passwords. Tests in the web,
server and browser layers open them with today's code; see [compat/README.md](compat/README.md),
including what to do when the stored format changes.

## Deploying on Railway

1. Create a project with a **Bucket** and a service from this repository. Railway builds the `Dockerfile` in the root.
2. On the service, add the bucket's variables as references: `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, `REGION`, `ENDPOINT`.
3. Set `ADMIN_TOKEN` (for takedowns), `ABUSE_CONTACT` (an e-mail address shown on the info page) and `CONTROLLER_NAME` (who runs the service, shown there as the data controller).
4. Set the health check path to `/healthz`, keep **one replica**, and generate a domain or add your own.
5. Optionally turn on **Serverless** (app sleeping), so the service stops when nobody uses it.

The service is stateless: everything lives in the bucket, so redeploys and sleeping don't lose data. With sleeping on:

- The first request after a quiet spell waits for a cold start. The pages retry API calls for about 20 seconds while the service wakes.
- Expired gifts are deleted at every start and then hourly while the service is up, so one may sit in the bucket until the next visit. The API refuses it from the moment it expires either way.
- The unwrap limit, the download cap per token, the daily creation cap and the storage cap live in the bucket and hold across restarts. The per-IP rate limits are in memory and reset when the service sleeps or redeploys.

### Configuration

Every limit can be changed with an environment variable:

| Variable | Default |
| --- | --- |
| `MAX_FILES` | 5 |
| `MAX_TOTAL_BYTES` | 26214400 (25 MB) |
| `GIFT_TTL_DAYS` | 90 |
| `MAX_UNLOCK_DAYS` | 60 |
| `MAX_UNWRAPS` | 10 |
| `CREATE_PER_IP_HOUR` / `CREATE_PER_IP_DAY` | 10 / 30 |
| `CREATE_PER_DAY` | 200 |
| `STORAGE_CAP_BYTES` | 5 GB |
| `UNWRAP_ATTEMPTS_PER_IP_HOUR` | 60 |
| `WRONG_PROOFS_PER_IP_HOUR` | 20 |
| `FETCHES_PER_FILE_PER_TOKEN` | 50 |

### Takedown

Gifts are encrypted, so the operator can't read them, only delete them. A report needs only the part of the link before `#`:

```sh
curl -X DELETE -H "Authorization: Bearer $ADMIN_TOKEN" https://<domain>/api/admin/gifts/<giftId>
```

### Usage

```sh
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" https://<domain>/api/admin/stats | jq
```

`stored` is what the bucket holds right now: gifts, how many of them were unwrapped at least once, and bytes. `days` has the totals per UTC day, newest first: `created`, `unwrapped`, `downloads` (by recipients), `deleted` (by the sender), `takedowns` and `expired`; `totals` adds them up. The daily totals live in `stats/daily.json` in the bucket and hold only numbers.

## Licence

MIT, see [LICENSE](LICENSE). Fonts: Fraunces and Inter, both under the SIL Open Font License.
