"""Opens every frozen gift in compat/ with today's pages, in a real browser (see compat/README.md).

    cd web && npx vite build
    cd ../server && uv run --with playwright python ../e2e/compat.py

For each gift, today's app gets the objects an earlier version stored, with its clock set to when the
gift was made. The browser then follows the gift's original link: countdown if locked, password if
set, unwrap, message, every file downloaded and compared byte for byte, and finally the original
delete link. Fails on any console error.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from playwright.sync_api import Browser, expect, sync_playwright

from inprocess import ROOT, Clock, load, read_bucket, serve

UNWRAP = re.compile(r"^(Rozbalit|Unwrap)$")
PASSWORD = re.compile(r"^(Heslo|Password)$")
DOWNLOAD = re.compile(r"^(Stáhnout|Download)$")
DELETE = re.compile(r"^(Smazat dárek|Delete gift)$")
DELETED = re.compile(r"^(Dárek je smazaný\.|The gift is deleted\.)$")


def check(browser: Browser, objects: dict[str, bytes], gift: dict[str, Any], errors: list[str]) -> None:
    storage = load(objects)
    clock = Clock(datetime.fromisoformat(gift["createdAt"]) + timedelta(minutes=1))
    label = gift["case"]
    with serve(storage, clock) as base:
        context = browser.new_context(locale="cs-CZ", accept_downloads=True)
        page = context.new_page()
        page.on(
            "console",
            lambda m: errors.append(f"[{label}] {m.text}")
            if m.type == "error" and not re.search(r"status of 4\d\d", m.text)
            else None,
        )
        page.on("pageerror", lambda e: errors.append(f"[{label}] {e}"))

        page.goto(base + gift["link"])
        if gift["unlockAt"]:
            expect(page.locator(".countdown")).to_be_visible(timeout=20000)
            clock.now = datetime.fromisoformat(gift["unlockAt"]) + timedelta(minutes=1)
            page.reload()
        if gift["password"]:
            page.get_by_role("button", name=UNWRAP).click()
            page.get_by_label(PASSWORD).fill(gift["password"])
        page.get_by_role("button", name=UNWRAP).click()

        expected = gift["expect"]
        expect(page.get_by_role("heading", name=expected["envelope"]["from"])).to_be_visible(timeout=20000)
        if expected["message"]:
            expect(page.locator(".paper")).to_contain_text(expected["message"])
        for file in expected["files"]:
            card = page.locator(".file-card", has_text=file["name"])
            with page.expect_download() as download:
                card.get_by_role("link", name=DOWNLOAD).click()
            data = Path(download.value.path()).read_bytes()
            assert hashlib.sha256(data).hexdigest() == file["sha256"], f"{label}: {file['name']} differs"

        page.goto(base + gift["deleteLink"])
        page.get_by_role("button", name=DELETE).click()
        expect(page.get_by_text(DELETED)).to_be_visible(timeout=20000)
        assert not [key for key, _ in storage.scan("gifts/") if gift["giftId"] in key], f"{label}: not deleted"
        context.close()
    print(f"ok  {label}")


def main() -> None:
    sets = sorted(path.parent for path in (ROOT / "compat").glob("*/gifts.json"))
    assert sets, "compat/ has no frozen gifts"
    errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel=os.environ.get("PW_CHANNEL") or None)
        for set_dir in sets:
            print(set_dir.name)
            objects = read_bucket(set_dir / "bucket")
            for gift in json.loads((set_dir / "gifts.json").read_text())["gifts"]:
                check(browser, objects, gift, errors)
        browser.close()
    if errors:
        raise SystemExit("console errors:\n" + "\n".join(errors))
    print("compat OK")


if __name__ == "__main__":
    main()
