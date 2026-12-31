"""Freezes gifts made by the current version, for the compatibility tests (see compat/README.md).

    cd web && npx vite build
    cd ../server && uv run --with playwright python ../e2e/compat_generate.py

Creates a few gifts through the real pages, in a real browser, against the real app with in-memory
storage. Writes what the server stored to compat/<date>/bucket/ and, to compat/<date>/gifts.json,
the links, passwords, unwrap proofs and what each gift must contain.

Add a new set whenever the stored format changes. Never edit or regenerate an existing set: those
are the gifts people already hold.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from playwright.sync_api import Browser, Page, expect, sync_playwright

from inprocess import ROOT, Clock, dump, serve, write_bucket
from rozbal.storage import MemoryStorage

FIXTURES = ROOT / "e2e" / "fixtures"
UNWRAP = re.compile(r"^(Rozbalit|Unwrap)$")
PASSWORD = re.compile(r"^(Heslo|Password)$")
DOWNLOAD = re.compile(r"^(Stáhnout|Download)$")

# One gift per stored shape worth keeping: text only, files with a password (non-ASCII, English
# recipient), a time lock with no message, and one already unwrapped with a download counted.
CASES: list[dict[str, Any]] = [
    {
        "case": "text",
        "to": "Žofie",
        "from": "Jenda",
        "message": "Veselé Vánoce! 🎄 Vstupenky najdeš na https://example.cz/vstupenky.",
        "files": [],
        "password": None,
        "hint": None,
        "lang": "cs",
    },
    {
        "case": "files-password",
        "to": "Ondřej",
        "from": "Bára",
        "message": "Two tickets, see you there.",
        "files": ["vstupenky.pdf", "fotka.png"],
        "password": "Štědrý večer 24",
        "hint": "Kde jsme se poznali",
        "lang": "en",
    },
    {
        "case": "locked",
        "to": "Babička",
        "from": "Vnoučata",
        "message": "",
        "files": ["pisnicka.wav"],
        "password": None,
        "hint": None,
        "lang": "cs",
        "unlockInDays": 2,
    },
    {
        "case": "opened",
        "to": "Tomáš",
        "from": "Eva",
        "message": "Už jednou rozbalený dárek.",
        "files": ["fotka.png"],
        "password": None,
        "hint": None,
        "lang": "cs",
        "openedBefore": True,
    },
]


def create(page: Page, base: str, case: dict[str, Any]) -> tuple[str, str]:
    page.goto(base + "/zabalit")
    page.get_by_label("Pro", exact=True).fill(case["to"])
    page.get_by_label("Od", exact=True).fill(case["from"])
    page.get_by_label("Vzkaz").fill(case["message"])
    if case["files"]:
        page.locator("#gift-files").set_input_files([str(FIXTURES / name) for name in case["files"]])
        expect(page.locator(".file-row")).to_have_count(len(case["files"]))
    if case.get("unlockInDays"):
        page.get_by_role("radio", name="Od data a času").click()
        page.locator("#gift-date").fill((date.today() + timedelta(days=case["unlockInDays"])).isoformat())
        page.locator("#gift-time").fill("18:00")
    if case["password"]:
        page.locator("#gift-password").fill(case["password"])
        page.locator("#gift-hint").fill(case["hint"])
    if case["lang"] == "en":
        page.get_by_role("radio", name="English").click()
    page.get_by_label("Zapamatovat si dárek").check()  # the delete link is read from the record below
    page.get_by_role("button", name="Zabalit dárek").click()
    expect(page.get_by_role("heading", name="Dárek je zabalený")).to_be_visible(timeout=20000)
    link = page.locator(".mono").inner_text().removeprefix(base)
    gift_id = link.split("/")[2].split("#")[0]
    delete_link = page.evaluate(
        "(id) => new Promise(r => { const req = indexedDB.open('rozbal'); req.onsuccess = () => {"
        " const g = req.result.transaction('gifts').objectStore('gifts').get(id);"
        " g.onsuccess = () => r(g.result.deleteLink); }; })",
        gift_id,
    )
    return link, str(delete_link).removeprefix(base)


def unwrap(browser: Browser, base: str, case: dict[str, Any], link: str) -> tuple[str, str]:
    """Opens the gift as a recipient; returns the proof the page sent and the token it got."""
    context = browser.new_context(locale="cs-CZ", accept_downloads=True)
    page = context.new_page()
    page.goto(base + link)
    if case["password"]:
        page.get_by_role("button", name=UNWRAP).click()
        page.get_by_label(PASSWORD).fill(case["password"])
    with page.expect_response(lambda r: r.url.endswith("/unwrap") and r.request.method == "POST") as answer:
        page.get_by_role("button", name=UNWRAP).click()
    response = answer.value
    assert response.status == 201, response.status
    proof = str(response.request.post_data_json["proof"])
    token = str(response.json()["unwrapToken"])
    expect(page.get_by_role("heading", name=case["from"])).to_be_visible(timeout=20000)
    if case.get("openedBefore"):
        card = page.locator(".file-card", has_text=case["files"][0])
        with page.expect_download():
            card.get_by_role("link", name=DOWNLOAD).click()
    context.close()
    return proof, token


def main() -> None:
    today = datetime.now(UTC).date().isoformat()
    out = ROOT / "compat" / today
    if out.exists():
        sys.exit(f"{out} exists; frozen sets are never regenerated")
    storage = MemoryStorage()
    clock = Clock(datetime.now(UTC))
    started = clock.now
    commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, cwd=ROOT).stdout.strip()

    with serve(storage, clock) as base, sync_playwright() as p:
        browser = p.chromium.launch(channel=os.environ.get("PW_CHANNEL") or None)
        sender = browser.new_context(locale="cs-CZ").new_page()
        links = [create(sender, base, case) for case in CASES]
        before = dump(storage)

        proofs: dict[str, tuple[str, str]] = {}
        for case, (link, _) in zip(CASES, links, strict=True):
            if not case.get("unlockInDays"):
                proofs[case["case"]] = unwrap(browser, base, case, link)
        after = dump(storage)
        clock.advance(days=max(c.get("unlockInDays", 0) for c in CASES) + 1)
        for case, (link, _) in zip(CASES, links, strict=True):
            if case.get("unlockInDays"):
                proofs[case["case"]] = unwrap(browser, base, case, link)
        browser.close()

    bucket: dict[str, bytes] = {k: v for k, v in before.items() if k.startswith("expiry/")}
    gifts = []
    for case, (link, delete_link) in zip(CASES, links, strict=True):
        gift_id = link.split("/")[2].split("#")[0]
        source = after if case.get("openedBefore") else before
        bucket.update({k: v for k, v in source.items() if k.startswith(f"gifts/{gift_id}/")})
        meta = json.loads(before[f"gifts/{gift_id}/meta.json"])
        proof, token = proofs[case["case"]]
        envelope: dict[str, Any] = {"to": case["to"], "from": case["from"], "lang": case["lang"]}
        if case["hint"]:
            envelope["hint"] = case["hint"]
        gifts.append(
            {
                "case": case["case"],
                "giftId": gift_id,
                "link": link,
                "deleteLink": delete_link,
                "password": case["password"],
                "proof": proof,
                "createdAt": meta["createdAt"],
                "unlockAt": meta["unlockAt"],
                "expiresAt": meta["expiresAt"],
                "expect": {
                    "envelope": envelope,
                    "message": case["message"],
                    "files": [
                        {
                            "name": name,
                            "size": (FIXTURES / name).stat().st_size,
                            "sha256": hashlib.sha256((FIXTURES / name).read_bytes()).hexdigest(),
                        }
                        for name in case["files"]
                    ],
                },
                "openedBefore": {"unwrapToken": token, "downloads": {"0": 1}} if case.get("openedBefore") else None,
            }
        )

    write_bucket(out / "bucket", bucket)
    (out / "gifts.json").write_text(
        json.dumps({"generatedAt": started.isoformat(), "commit": commit, "gifts": gifts}, ensure_ascii=False, indent=2)
        + "\n"
    )
    print(f"froze {len(gifts)} gifts, {len(bucket)} objects in {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
