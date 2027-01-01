"""End-to-end smoke test against a running Dárečky server.

    python e2e/smoke.py http://localhost:8000

Drives real Chrome through: create (files + message + password) → owner view → recipient: wrong
password, right password, unwrap, previews → reload without counting → new tab doesn't know it →
"forget all" there reaches the first tab → second
browser fails to load, ticks "remember", tries again, counts once and reopens freely → locked gift
shows a countdown → a remembered gift goes by the server's time, whatever the device clock → delete.
Then two tabs at once: neither undoes what the other remembered or forgot. Last, a browser that can't
save a ticked gift says so.
Also checks that nothing is stored without an action or a tick. Fails on any console error (CSP
violations included).
"""

from __future__ import annotations

import os
import re
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from playwright.sync_api import Browser, BrowserContext, Page, Route, expect, sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
FIXTURES = Path(__file__).parent / "fixtures"
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
errors: list[str] = []
REMEMBER = "Zapamatovat si dárek v tomhle prohlížeči"
REMEMBERED = """async () => {
  if (!(await indexedDB.databases()).length) return 0;
  const db = await new Promise((done) => { const r = indexedDB.open('rozbal'); r.onsuccess = () => done(r.result); });
  const count = await new Promise((done) => {
    const r = db.transaction('gifts').objectStore('gifts').count(); r.onsuccess = () => done(r.result);
  });
  db.close();
  return count;
}"""
NOT_REMEMBERED = re.compile("Prohlížeč si dárek nezapamatoval")
# Messages from other tabs arrive late, as in a busy tab.
SLOW_MESSAGES = """
  const Real = BroadcastChannel;
  window.BroadcastChannel = class {
    constructor(name) { this.real = new Real(name); }
    set onmessage(f) { this.real.onmessage = (event) => setTimeout(() => f(event), 2500); }
    postMessage(data) { this.real.postMessage(data); }
    close() { this.real.close(); }
  };
"""
STORED = "async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length]"


def watch(page: Page, label: str) -> Page:
    def on_console(msg) -> None:  # type: ignore[no-untyped-def]
        # Expected 4xx answers (wrong password, deleted gift) show up as console errors; anything
        # else, including CSP violations and script errors, fails the run.
        if msg.type == "error" and not re.search(r"status of 4\d\d", msg.text):
            errors.append(f"[{label}] console: {msg.text}")

    page.on("console", on_console)
    page.on("pageerror", lambda exc: errors.append(f"[{label}] pageerror: {exc}"))
    return page


def config_with(route: Route, **changes: object) -> None:
    response = route.fetch()
    route.fulfill(response=response, json={**response.json(), **changes})


def context(browser: Browser) -> BrowserContext:
    return browser.new_context(locale="cs-CZ", viewport={"width": 390, "height": 844}, accept_downloads=True)


def create_gift(page: Page, *, password: str | None, unlock_tomorrow: bool = False) -> tuple[str, str]:
    page.goto(BASE + "/")
    expect(page.get_by_role("heading", name="Zabal dárek do odkazu")).to_be_visible()
    shot(page, "l1-landing")
    page.get_by_role("link", name="Zabalit dárek").first.click()
    expect(page).to_have_url(BASE + "/zabalit")
    expect(page.get_by_role("heading", name="Zabal dárek", exact=True)).to_be_visible()
    page.get_by_label("Pro", exact=True).fill("Bety")
    page.get_by_label("Od", exact=True).fill("Jenda")
    page.get_by_label("Vzkaz").fill("Veselé Vánoce! Podrobnosti: https://example.cz/vstupenky.")
    page.locator("#gift-files").set_input_files(
        [str(FIXTURES / n) for n in ["fotka.png", "vstupenky.pdf", "pisnicka.wav", "poznamka.svg"]]
    )
    expect(page.locator(".file-row")).to_have_count(4)
    shot(page, "c1-form")
    if unlock_tomorrow:
        page.get_by_role("radio", name="Od data a času").click()
        page.locator("#gift-date").fill((date.today() + timedelta(days=2)).isoformat())
        page.locator("#gift-time").fill("18:00")
    if password:
        page.locator("#gift-password").fill(password)
        page.locator("#gift-hint").fill("Kde jsme se potkali")
    expect(page.get_by_label(REMEMBER)).not_to_be_checked()
    page.get_by_label(REMEMBER).check()
    page.get_by_role("button", name="Zabalit dárek").click()
    expect(page.get_by_role("heading", name="Dárek je zabalený")).to_be_visible(timeout=20000)
    link = page.locator(".mono").inner_text()
    assert re.match(rf"^{re.escape(BASE)}/g/[A-Za-z0-9]{{12}}#[A-Za-z0-9_-]{{22}}$", link), link
    if password:
        expect(page.get_by_text("Nezapomeň obdarovanému říct heslo.")).to_be_visible()
    expect(page.locator("canvas.qr")).to_be_visible()
    shot(page, "c3-created")
    page.get_by_role("button", name="Kopírovat odkaz pro smazání").scroll_into_view_if_needed()
    delete_link = page.evaluate(
        "() => new Promise(r => { const req = indexedDB.open('rozbal'); req.onsuccess = () => {"
        " const tx = req.result.transaction('gifts'); const all = tx.objectStore('gifts').getAll();"
        " all.onsuccess = () => r(all.result.at(-1).deleteLink); }; })"
    )
    return link, delete_link


def shot(page: Page, name: str) -> None:
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def check_revealed(page: Page) -> None:
    expect(page.get_by_role("heading", name="Jenda")).to_be_visible(timeout=20000)
    expect(page.get_by_text("V dárku jsou 4 soubory")).to_be_visible()
    link = page.locator(".paper a")
    expect(link).to_have_attribute("href", "https://example.cz/vstupenky")
    expect(link).to_have_attribute("rel", "noopener noreferrer nofollow")
    image = page.locator(".file-card img")
    expect(image).to_be_visible()
    assert page.evaluate("() => document.querySelector('.file-card img').naturalWidth") == 40
    expect(page.locator(".file-card canvas")).to_be_visible(timeout=15000)
    expect(page.get_by_text("Strana 1 ze 2")).to_be_visible()
    page.get_by_role("button", name="Další strana").click()
    expect(page.get_by_text("Strana 2 ze 2")).to_be_visible()
    expect(page.locator(".file-card audio")).to_have_count(1)
    # The SVG must not be previewed or rendered anywhere: download only.
    assert page.locator(".file-card img[alt='poznamka.svg']").count() == 0
    with page.expect_download() as info:
        page.locator(".file-card", has_text="vstupenky.pdf").get_by_role("link", name="Stáhnout").click()
    path = info.value.path()
    assert Path(path).read_bytes() == (FIXTURES / "vstupenky.pdf").read_bytes()
    expect(page.get_by_text("Dárek zmizí")).to_be_visible()
    shot(page, "5-revealed")


def check_tabs(browser: Browser) -> None:
    def forget_all(tab: Page) -> None:
        tab.goto(BASE + "/info")
        tab.get_by_role("button", name="Zapomenout všechny dárky").click()
        expect(tab.get_by_text("Prohlížeč si už žádné dárky nepamatuje.")).to_be_visible()
        tab.wait_for_timeout(300)  # the message to the other tabs

    # Everything is forgotten in another tab while a ticked gift is still being uploaded.
    browser_a = context(browser)
    sender, other = watch(browser_a.new_page(), "tabs: sender"), watch(browser_a.new_page(), "tabs: other")
    held: list[Route] = []
    sender.route("**/api/gifts", held.append)
    sender.goto(BASE + "/zabalit")
    sender.get_by_label("Vzkaz").fill("Ahoj z panelu")
    sender.get_by_label(REMEMBER).check()
    with sender.expect_request("**/api/gifts"):
        sender.get_by_role("button", name="Zabalit dárek").click()
    forget_all(other)
    held.pop().continue_()
    expect(sender.get_by_role("heading", name="Dárek je zabalený")).to_be_visible(timeout=20000)
    link = sender.locator(".mono").inner_text()
    assert sender.evaluate(STORED) == [0, 0, 0], "a gift being created came back after all were forgotten"
    expect(sender.get_by_role("alert")).to_have_text(NOT_REMEMBERED)

    # The same while a ticked gift is being unwrapped.
    browser_b = context(browser)
    first, other = watch(browser_b.new_page(), "tabs: first"), watch(browser_b.new_page(), "tabs: other")
    first.route("**/unwrap", held.append)
    first.goto(link)
    first.get_by_label(REMEMBER).check()
    with first.expect_request("**/unwrap"):
        first.get_by_role("button", name="Rozbalit").click()
    forget_all(other)
    held.pop().continue_()
    expect(first.get_by_text("Ahoj z panelu")).to_be_visible(timeout=20000)
    assert first.evaluate(STORED) == [0, 0, 0], "a gift being unwrapped came back after all were forgotten"
    expect(first.get_by_role("alert")).to_have_text(NOT_REMEMBERED)

    # The same, but the news reaches the tab only after it has saved the gift.
    late = watch(browser_b.new_page(), "tabs: late")
    late.add_init_script(SLOW_MESSAGES)
    late.route("**/unwrap", held.append)
    late.goto(link)
    late.get_by_label(REMEMBER).check()
    with late.expect_request("**/unwrap"):
        late.get_by_role("button", name="Rozbalit").click()
    forget_all(other)
    held.pop().continue_()
    expect(late.get_by_text("Ahoj z panelu")).to_be_visible(timeout=20000)
    late.wait_for_timeout(3000)
    assert late.evaluate(REMEMBERED) == 0, "a gift saved before the news came stayed remembered"
    assert late.evaluate("sessionStorage.length") == 0, "a token saved before the news came stayed"

    # Both tabs unwrap the same gift and only the first one is ticked: the other must not forget it.
    browser_c = context(browser)
    first, other = watch(browser_c.new_page(), "tabs: first"), watch(browser_c.new_page(), "tabs: other")
    for tab in (first, other):
        tab.goto(link)
        expect(tab.get_by_role("button", name="Rozbalit")).to_be_visible(timeout=20000)
    first.get_by_label(REMEMBER).check()
    for tab in (first, other):
        tab.get_by_role("button", name="Rozbalit").click()
        expect(tab.get_by_text("Ahoj z panelu")).to_be_visible(timeout=20000)
    assert first.evaluate(REMEMBERED) == 1, "an unticked tab forgot what another tab remembers"

    # Forgetting works even while another tab has the database open.
    first.evaluate("async () => { window.held = await new Promise((done) => {"
                   " const r = indexedDB.open('rozbal'); r.onsuccess = () => done(r.result); }); }")
    forget_all(other)
    assert other.evaluate(REMEMBERED) == 0, "a gift survived because another tab had the database open"


def check_storage_failure(browser: Browser) -> None:
    # Site data is blocked: the sender learns that only the links on the page are left.
    sender = watch(context(browser).new_page(), "storage: sender")
    sender.add_init_script("IDBFactory.prototype.open = () => { throw new DOMException('blocked', 'SecurityError'); }")
    sender.goto(BASE + "/zabalit")
    sender.get_by_label("Vzkaz").fill("Ahoj bez paměti")
    sender.get_by_label(REMEMBER).check()
    sender.get_by_role("button", name="Zabalit dárek").click()
    expect(sender.get_by_role("heading", name="Dárek je zabalený")).to_be_visible(timeout=20000)
    expect(sender.get_by_role("alert")).to_have_text(NOT_REMEMBERED)
    shot(sender, "c2-remember-failed")
    link = sender.locator(".mono").inner_text()

    # Storage is full: the write is accepted, but the transaction is rolled back.
    recipient = context(browser)
    page = watch(recipient.new_page(), "storage: recipient")
    page.add_init_script(
        "const put = IDBObjectStore.prototype.put;"
        "IDBObjectStore.prototype.put = function (v) { const r = put.call(this, v); this.transaction.abort(); return r; }"
    )
    page.goto(link)
    page.get_by_label(REMEMBER).check()
    page.get_by_role("button", name="Rozbalit").click()
    expect(page.get_by_text("Ahoj bez paměti")).to_be_visible(timeout=20000)
    expect(page.get_by_role("alert")).to_have_text(NOT_REMEMBERED)
    shot(page, "3-remember-failed")

    # The browser can't tell other tabs: what it has is emptied, but it doesn't claim that all is forgotten.
    alone = context(browser)
    page = watch(alone.new_page(), "storage: no messages")
    page.add_init_script("delete window.BroadcastChannel")
    page.goto(link)
    page.get_by_label(REMEMBER).check()
    page.get_by_role("button", name="Rozbalit").click()
    expect(page.get_by_text("Ahoj bez paměti")).to_be_visible(timeout=20000)
    assert page.evaluate(REMEMBERED) == 1
    page.goto(BASE + "/info")
    page.get_by_role("button", name="Zapomenout všechny dárky").click()
    expect(page.get_by_role("alert")).to_have_text(re.compile("Smaž data stránky v nastavení prohlížeče"))
    assert page.evaluate(REMEMBERED) == 0

    # Without session storage, trying again after a failed load must not cost another unwrap.
    gift_api = link.split("#")[0].replace("/g/", "/api/gifts/")
    used = page.request.get(gift_api).json()["unwrapsUsed"]
    blocked = watch(context(browser).new_page(), "storage: no session")
    blocked.add_init_script(
        "Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } })"
    )
    blocked.route("**/manifest", lambda route: route.fulfill(status=429, json={"error": "rate_limited"}))
    blocked.goto(link)
    blocked.get_by_role("button", name="Rozbalit").click()
    expect(blocked.get_by_text("Něco se pokazilo.")).to_be_visible(timeout=20000)
    blocked.unroute("**/manifest")
    blocked.get_by_role("button", name="Rozbalit").click()
    expect(blocked.get_by_text("Ahoj bez paměti")).to_be_visible(timeout=20000)
    assert page.request.get(gift_api).json()["unwrapsUsed"] == used + 1, "trying again cost another unwrap"

    # Not ticked: nothing was asked for, so there is nothing to report.
    other = watch(recipient.new_page(), "storage: not ticked")
    other.goto(link)
    other.get_by_role("button", name="Rozbalit").click()
    expect(other.get_by_text("Ahoj bez paměti")).to_be_visible(timeout=20000)
    expect(other.get_by_role("alert")).to_have_count(0)


def main() -> None:
    with sync_playwright() as p:
        # PW_CHANNEL=chrome uses an installed Chrome; CI uses Playwright's bundled Chromium.
        browser = p.chromium.launch(channel=os.environ.get("PW_CHANNEL") or None, headless=True)

        # Someone who only looks around leaves with nothing stored: that is why there's no consent banner.
        visitor = context(browser)
        v = watch(visitor.new_page(), "visitor")
        for path in ("/", "/zabalit", "/info", "/g/AAAAAAAAAAAA#AAAAAAAAAAAAAAAAAAAAAA"):
            v.goto(BASE + path)
            v.wait_for_load_state("networkidle")
            assert v.evaluate(STORED) == [0, 0, 0], f"{path} stored something in the browser"
        assert visitor.cookies() == [], "the site set a cookie"
        visitor.close()

        sender = context(browser)
        s = watch(sender.new_page(), "sender")
        link, delete_link = create_gift(s, password="vánoce")
        print("created", link)

        # Sender's own browser: owner view, never counted.
        s.goto(link)
        expect(s.get_by_role("heading", name="Tohle je tvůj dárek")).to_be_visible(timeout=20000)
        expect(s.get_by_text("Rozbaleno 0× z 10")).to_be_visible()
        shot(s, "owner")

        # Recipient: wrong password, then right one.
        recipient = context(browser)
        r = watch(recipient.new_page(), "recipient")
        r.goto(link)
        expect(r.get_by_role("heading", name="Je čas rozbalit dárek")).to_be_visible(timeout=20000)
        shot(r, "2-ready")
        r.get_by_role("button", name="Rozbalit").click()
        expect(r.get_by_role("heading", name="Dárek je zamčený heslem")).to_be_visible()
        expect(r.get_by_text("Kde jsme se potkali")).to_be_visible()
        r.get_by_label("Heslo").fill("špatně")
        r.get_by_role("button", name="Rozbalit").click()
        expect(r.get_by_text("Tohle heslo nesedí.")).to_be_visible(timeout=15000)
        shot(r, "3-password")
        r.get_by_label("Heslo").fill("vánoce")
        r.get_by_role("button", name="Rozbalit").click()
        check_revealed(r)

        # Not ticked, so only this tab remembers it: a reload asks for the password, but doesn't count.
        assert r.evaluate(STORED) == [0, 1, 0], "an unticked gift must leave only the tab's token"
        r.reload()
        expect(r.get_by_role("heading", name="Dárek je zamčený heslem")).to_be_visible(timeout=20000)
        r.get_by_label("Heslo").fill("špatně")
        r.get_by_role("button", name="Rozbalit").click()
        expect(r.get_by_text("Tohle heslo nesedí.")).to_be_visible(timeout=15000)
        r.get_by_label("Heslo").fill("vánoce")
        r.get_by_role("button", name="Rozbalit").click()
        expect(r.get_by_role("heading", name="Jenda")).to_be_visible(timeout=20000)
        s.reload()
        expect(s.get_by_text("Rozbaleno 1× z 10")).to_be_visible(timeout=20000)
        again = watch(recipient.new_page(), "recipient, new tab")
        again.goto(link)
        expect(again.get_by_role("heading", name="Je čas rozbalit dárek")).to_be_visible(timeout=20000)

        # "Forget all" in one tab also reaches the tab where the gift is open.
        again.goto(BASE + "/info")
        again.get_by_role("button", name="Zapomenout všechny dárky").click()
        expect(again.get_by_text("Prohlížeč si už žádné dárky nepamatuje.")).to_be_visible()
        for _ in range(50):
            if r.evaluate("sessionStorage.length") == 0:
                break
            r.wait_for_timeout(100)
        else:
            raise AssertionError("the other tab kept its token after all gifts were forgotten")
        r.reload()
        expect(r.get_by_role("heading", name="Je čas rozbalit dárek")).to_be_visible(timeout=20000)
        again.close()

        # A second browser counts as a second unwrap. The first try fails to load; ticking the box before
        # the next one still counts, and then it reopens straight to the open gift.
        other = context(browser)
        o = watch(other.new_page(), "other")
        o.goto(link)
        expect(o.get_by_label(REMEMBER)).not_to_be_checked(timeout=20000)
        o.route("**/manifest", lambda route: route.fulfill(status=429, json={"error": "rate_limited"}))
        o.get_by_role("button", name="Rozbalit").click()
        o.get_by_label("Heslo").fill("vánoce")
        o.get_by_role("button", name="Rozbalit").click()
        expect(o.get_by_text("Něco se pokazilo.")).to_be_visible(timeout=20000)
        o.unroute("**/manifest")
        o.get_by_label(REMEMBER).check()
        o.get_by_role("button", name="Rozbalit").click()
        o.get_by_label("Heslo").fill("vánoce")
        o.get_by_role("button", name="Rozbalit").click()
        expect(o.get_by_role("heading", name="Jenda")).to_be_visible(timeout=20000)
        o.close()
        o = watch(other.new_page(), "other, new tab")
        o.goto(link)
        expect(o.get_by_role("heading", name="Jenda")).to_be_visible(timeout=20000)
        assert o.locator(".gift-stage").count() == 0
        s.reload()
        expect(s.get_by_text("Rozbaleno 2× z 10")).to_be_visible(timeout=20000)

        # Missing key in the link.
        o.goto(link.split("#")[0])
        expect(o.get_by_role("heading", name="Odkaz je neúplný")).to_be_visible()
        shot(o, "e1-incomplete")

        # A gift for later shows the countdown.
        later_link, _ = create_gift(s, password=None, unlock_tomorrow=True)
        fresh = context(browser)
        f = watch(fresh.new_page(), "fresh")
        f.goto(later_link)
        expect(f.get_by_role("heading", name="Tvůj dárek už čeká")).to_be_visible(timeout=20000)
        expect(f.locator(".countdown strong").first).to_have_text(re.compile(r"^[12]$"))
        shot(f, "1-locked")

        # Info page and delete.
        f.goto(BASE + "/info")
        expect(f.get_by_role("heading", name="Jak Dárečky chrání tvůj dárek")).to_be_visible()
        expect(f.locator("main")).to_contain_text("Dárek je dostupný nejvýš 90 dní.")
        shot(f, "info")
        f.route("**/api/config", lambda route: config_with(route, giftTtlDays=2))
        f.reload()
        expect(f.locator("main")).to_contain_text("Dárek je dostupný nejvýš 2 dny.")
        assert "90 dní" not in f.locator("main").inner_text(), "the info page promises a fixed 90 days"
        f.get_by_role("button", name="Switch to English").click()
        expect(f.locator("main")).to_contain_text("A gift is available for 2 days at most.")
        assert not re.search(r"90 days|\{\w+\}", f.locator("main").inner_text())

        # A remembered gift goes by the server's time: a device clock that runs ahead doesn't delete it,
        # one that runs behind doesn't keep it. Neither visit tells the server which gift it is.
        now = datetime.now(UTC)
        about_gifts: list[str] = []
        o.on("request", lambda request: about_gifts.append(request.url) if "/api/gifts" in request.url else None)
        other.clock.set_fixed_time(now + timedelta(days=200))
        o.goto(BASE + "/")
        o.wait_for_load_state("networkidle")
        assert o.evaluate(REMEMBERED) == 1, "a clock that runs ahead deleted a remembered gift"
        other.clock.set_fixed_time(now - timedelta(days=200))
        o.route("**/api/config", lambda route: config_with(route, serverTime=(now + timedelta(days=91)).isoformat()))
        o.goto(BASE + "/")
        o.wait_for_load_state("networkidle")
        assert o.evaluate(REMEMBERED) == 0, "a clock that runs behind kept an expired gift"
        assert about_gifts == [], "cleanup told the server which gifts are remembered"

        s.goto(delete_link)
        expect(s.get_by_role("heading", name="Smazat dárek")).to_be_visible(timeout=20000)
        expect(s.get_by_text("Rozbaleno 2× z 10")).to_be_visible()
        s.get_by_role("button", name="Smazat dárek").click()
        expect(s.get_by_role("heading", name="Dárek je smazaný.")).to_be_visible(timeout=20000)
        r.goto("about:blank")
        r.goto(link)
        expect(r.get_by_role("heading", name="Dárek tu už není")).to_be_visible(timeout=20000)

        check_tabs(browser)
        check_storage_failure(browser)
        browser.close()

    if errors:
        print("\n".join(errors))
        raise SystemExit(1)
    print("smoke OK")


if __name__ == "__main__":
    main()
