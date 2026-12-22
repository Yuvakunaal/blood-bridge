"""Exercise the built sites with local axe-core, no model or credentials."""

from pathlib import Path
from datetime import datetime, timedelta, timezone
from contextlib import ExitStack
from isolated_bank import isolated_bank
from round_o import round_o
import json
import re
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
AXE = (ROOT / "node_modules/axe-core/axe.min.js").read_text()
errors = []


def scan(page, state):
    page.wait_for_timeout(200)
    round_o(page, state)
    if not page.evaluate("typeof axe !== 'undefined'"):
        page.evaluate("() => {" + AXE + "\n}")
    findings = page.evaluate("""async () => {
        const results = await axe.run(document);
        return results.violations.map(v => [v.id, v.impact, v.nodes.map(n =>
            [n.target, n.failureSummary])]);
    }""")
    for rule, impact, nodes in findings:
        print(state, impact, rule, len(nodes), nodes[0])
        if impact in ("serious", "critical"):
            errors.append((state, rule))
    print(state, "scanned")


def exercise(page, opener, state, desk=False):
    opener.focus()
    page.keyboard.press("Enter")
    dialog = page.get_by_role("dialog")
    dialog.wait_for()
    scan(page, state)
    if desk:
        page.get_by_role("tab", name="Flow").press("ArrowRight")
        scan(page, state + " log")
    for key in ["Shift+Tab", "Tab", "Tab", "Shift+Tab"]:
        page.keyboard.press(key)
        if not dialog.evaluate("d => d.contains(document.activeElement)"):
            errors.append((state, "focus escaped", key))
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")
    page.wait_for_timeout(150)
    if not opener.evaluate("b => b === document.activeElement"):
        errors.append((state, "focus did not return"))


def check(browser, site, width, bank):
    state = f"{site['id']} {width}"
    page = browser.new_page(
        viewport={"width": width, "height": 900}, reduced_motion="reduce"
    )
    page.set_default_timeout(8000)
    page.on("pageerror", lambda e: errors.append((state, str(e))))
    page.on(
        "console",
        lambda m: errors.append((state, m.text)) if m.type == "error" else None,
    )
    if bank:
        page.route(bank.api + "**", bank.handle)
        saved = bank.request(
            "holds",
            "POST",
            json.dumps(
                dict(
                    requestRef="BB-ABC234",
                    group="O-",
                    units=1,
                    neededBy=(datetime.now(timezone.utc) + timedelta(hours=2))
                    .isoformat(timespec="milliseconds")
                    .replace("+00:00", "Z"),
                    callerOrigin="http://127.0.0.1:8090",
                )
            ),
        )["data"]
        reference = saved["hold"]["reference"]
    page.goto(site["origins"]["local"] + "/")
    page.locator(".ns-tbox").first.wait_for(state="attached")
    desk = site["kind"] == "desk"

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    if desk:
        nav = page.get_by_role("navigation", name="Desk sections")
        if width == 390:
            for name in ("Request", "Assistant", "Offers"):
                link = nav.get_by_role("link", name=name)
                link.focus()
                link.press("Enter")
                target = page.locator("#desk-" + name.lower())
                assert target.evaluate("el => el === document.activeElement"), name
                assert target.bounding_box()["y"] >= nav.bounding_box()["height"] - 1, name
                assert nav.bounding_box()["y"] == 0, name
            assert page.locator("#desk-offers").bounding_box()["height"] <= 56
            page.evaluate("scrollTo(0,0)")
        else:
            assert not nav.is_visible()
    if not desk:
        edit = page.get_by_role("button", name=re.compile("^Edit .* stock$")).first
        edit.wait_for()

    def check_stock():
        if desk:
            return
        board = page.locator(".stock-board")
        assert board.evaluate("""table => {
            const wrapper = table.parentElement;
            const visible = el => {
                const box = el.getBoundingClientRect();
                return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
            };
            return wrapper.scrollWidth <= wrapper.clientWidth + 1 &&
                table.tBodies[0].rows.length === 8 &&
                [...table.tBodies[0].rows].every(row =>
                    [...row.cells].every(visible) && visible(row.querySelector('button[aria-label^="Edit"]')) &&
                    (innerWidth >= 1024 ? getComputedStyle(row).display === "table-row" :
                        row.cells[4].getBoundingClientRect().top > row.cells[0].getBoundingClientRect().top));
        }"""), state

    def check_header():
        group = page.get_by_role("group", name="Assistant reply language")
        assert group.evaluate("""el => {
            const title = el.closest("header").querySelector("h2").getBoundingClientRect();
            const selected = getComputedStyle(el.querySelector('[aria-pressed="true"]'));
            const panel = getComputedStyle(el.closest("section"));
            const send = getComputedStyle(el.closest("section").querySelector("#ns-send"));
            return send.backgroundColor === selected.backgroundColor
                && send.borderTopColor === selected.backgroundColor
                && send.color === selected.color
                && el.getBoundingClientRect().left - title.right >= 15
                && selected.backgroundColor === getComputedStyle(el).color
                && selected.color === panel.backgroundColor;
        }"""), state
        return page.locator("header .site-mark").evaluate("el => getComputedStyle(el).backgroundColor")

    check_stock()
    if not desk:
        assert round_o(page, state) >= 2, state
    logo = check_header()
    scan(page, state)
    button("Dark theme").press("Enter")
    scan(page, state + " dark")
    assert check_header() == logo, state
    check_stock()
    button("Light theme").press("Enter")
    exercise(page, button("Activity"), state + " activity", desk)
    if desk:
        button("Try the guided demo (no key needed)").press("Enter")
        button("Draft request").press("Enter")
        button("Sign off").wait_for()
        scan(page, state + " demo")
        assert button("Sign off").evaluate("b => b === document.activeElement"), state
        exercise(page, button("Sign off"), state + " sign off")
    else:
        exercise(page, button("Approve " + reference), state + " approve")
        exercise(page, button("Reject " + reference), state + " reject")
        exercise(page, edit, state + " stock")
        exercise(page, button("Refill sample stock"), state + " refill")
        # A successful decision removes its trigger. Return to the inbox heading.
        button("Approve " + reference).press("Enter")
        button("Approve hold").press("Enter")
        page.get_by_role("dialog").wait_for(state="hidden")
        page.wait_for_timeout(200)
        if not page.get_by_role("heading", name="Holds waiting for approval").evaluate(
            "heading => heading === document.activeElement"
        ):
            errors.append((state, "lost focus after decision"))
    page.close()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    for width in (1440, 390, 1024):
        for file in sorted((ROOT / "sites").glob("*.json")):
            site = json.loads(file.read_text())
            with ExitStack() as stack:
                bank = (
                    stack.enter_context(isolated_bank(site["id"]))
                    if site["kind"] == "bank"
                    else None
                )
                check(browser, site, width, bank)
    browser.close()
assert not errors, errors
