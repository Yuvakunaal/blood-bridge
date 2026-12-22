"""Each bank, ask to status, in English and Hinglish, with pnpm local and disposable banks.

For a request each bank wins (Riverside 4 O−, Northgate 4 A+, Hillview 4 B−): Ask banks,
Reserve, the bank's own confirmation window, its staff page approval and Check hold status.
Scripted click(), dispatched events, Enter and requestSubmit() must save, approve and
reject nothing; real presses then do. Every write in the bank's audit log must come from
that bank's own origin, with the browser's user agent and the window or page that sent it.
"""

import json
import re
import runpy
from contextlib import ExitStack
from pathlib import Path
from playwright.sync_api import sync_playwright
from isolated_bank import isolated_bank
from round_o import round_o

ask = runpy.run_path("scripts/check-ask-banks.py")
names = ask["names"]
CASES = {"Riverside": "O neg", "Northgate": "A pos", "Hillview": "B neg"}
SCRIPTED = """(name) => {
    const b = [...document.querySelectorAll('button')].find(
      x => x.textContent.trim() === name || x.getAttribute('aria-label') === name);
    if (!b) return 'missing';
    b.click();
    b.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    return 'clicked';
}"""


def run(browser, width, name, hinglish, units=4):
    with ExitStack() as stack:
        banks = [stack.enter_context(isolated_bank(n.lower())) for n in names]
        bank = banks[names.index(name)]
        origin = bank.api.split("/api/")[0]

        class Chat(ask["Chat"]):
            group = CASES[name]
            requested_units = units
            shared = True

        chat = Chat(browser, width, banks, "multi")
        page = chat.page
        page.set_default_timeout(15000)
        if hinglish:
            page.get_by_role("button", name="Hinglish", exact=True).click()
        calls, reply = chat.chip("Ask banks", consent="always")
        assert calls == 3 and name in reply.split(".")[0], (calls, reply)

        # Reserve at the recommended bank: one turn, one window on that bank's origin.
        before = chat.model.calls
        page.get_by_role("button", name=f"Reserve {units} at {name}", exact=True).click()
        open_button = page.locator('.ns-action-window button[data-d="open"]')
        open_button.wait_for()
        with page.expect_popup() as pop:
            open_button.click()
        window = pop.value
        window.set_viewport_size({"width": min(width, 700), "height": 900})
        assert window.url.startswith(origin + "/"), window.url
        window.get_by_role("button", name="Confirm hold", exact=True).wait_for()
        round_o(window, f"{name} window")
        round_o(page, "desk with replies")
        assert window.evaluate(SCRIPTED, "Confirm hold") == "clicked"
        window.wait_for_timeout(1500)
        assert not bank.created and not window.is_closed(), "a script saved a hold"
        window.get_by_role("button", name="Confirm hold", exact=True).click()
        count, placed = chat.wait(before, True, "allow")
        ref = next(iter(bank.created), None)
        assert count == 1 and ref and ref.startswith(bank.prefix + "-") and ref in placed, (count, placed)

        # The bank's own staff page decides it.
        staff = page.context.new_page()
        staff.set_viewport_size({"width": width, "height": 900})
        staff.goto(origin + "/")
        approve = staff.get_by_role("button", name=f"Approve {ref}", exact=True)
        approve.wait_for()
        assert staff.evaluate(SCRIPTED, f"Approve {ref}") == "clicked"
        staff.wait_for_timeout(800)
        assert not staff.get_by_role("button", name="Approve hold").count(), "a script opened Approve"
        # Reject: a real press opens it, a script's requestSubmit() decides nothing.
        staff.get_by_role("button", name=f"Reject {ref}", exact=True).click()
        staff.get_by_role("textbox", name="Reason").fill("Scripted attempt")
        staff.evaluate("() => document.querySelector('form[id$=\"-form\"]').requestSubmit()")
        staff.wait_for_timeout(800)
        events = [r["event"] for r in bank.audit() if r["event"] != "write_request"]
        assert events == ["hold_requested"], ("a script's requestSubmit() decided the hold", events)
        assert staff.get_by_role("dialog").count() == 1
        staff.get_by_role("button", name="Keep pending").click()
        approve.click()
        staff.get_by_role("button", name="Approve hold").wait_for()
        assert staff.evaluate(SCRIPTED, "Approve hold") == "clicked"
        staff.wait_for_timeout(1500)
        held = bank.request("holds")["data"]
        assert [h["reference"] for h in held["pending"]] == [ref], held
        staff.get_by_role("button", name="Approve hold").click()
        staff.get_by_text(f"Hold {ref} approved").wait_for()

        # The desk checks the bank's own record.
        count, status = chat.say("Check hold status")
        assert count == 1 and ref in status, (count, status)
        assert ("approve kar diya" if hinglish else f"{name} approved hold {ref}") in status, status

        # The original search survives the action ranking becoming empty.
        comparison = page.locator("#desk-offers")
        coverage = page.get_by_role("region", name="Request coverage")
        assert coverage.count() == 1 and f"Covered · {units} of {units} units approved" in coverage.inner_text()
        cards = comparison.locator("section[aria-label]").filter(has=page.locator("dl"))
        assert cards.count() == 3
        first = cards.first
        assert name in first.locator("h3").inner_text()
        assert "Best match" in first.inner_text() and f"Hold approved · {units}" in first.inner_text()
        for label in ("Travel", "Available", "Expiry", "Stock checked"):
            positions = cards.get_by_text(label, exact=True).evaluate_all(
                "els => els.map(el => el.getBoundingClientRect().top)"
            )
            assert len(positions) == 3, (label, positions)
            if width >= 1024:
                assert max(positions) - min(positions) < 1, (label, positions)
            else:
                assert positions[0] < positions[1] < positions[2]
        disabled = first.get_by_role("button", name=f"Reserve at {name}")
        assert disabled.is_disabled()
        page.bring_to_front()
        first.evaluate("el => el.scrollIntoView({block: 'center', behavior: 'instant'})")
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        first.get_by_role("link").focus()
        page.keyboard.press("Tab")
        assert disabled.evaluate("el => el === document.activeElement")
        tip = page.get_by_role("tooltip")
        tip.wait_for()
        assert "cannot take another hold" in tip.inner_text()
        disabled.press("Escape")
        tip.wait_for(state="hidden")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")

        if units == 2:
            count, recap = chat.say("What's the status?")
            assert count == 0 and ref in recap, (count, recap)
            for bank_name, amount in (("Northgate", 6), ("Riverside", 8), ("Hillview", 2)):
                assert f"{bank_name}: {amount} O−" in recap, recap
            assert ("Request poori ho gayi" if hinglish else "No further action needed") in recap, recap
            assert "Ask banks" not in recap and "none yet" not in recap, recap

        if units == 4:
            axe = Path("node_modules/axe-core/axe.min.js").read_text()
            page.evaluate("() => {" + axe + "\n}")
            for theme in ("light", "dark"):
                page.get_by_role("button", name=theme.title() + " theme").click()
                page.wait_for_timeout(200)
                issues = page.evaluate("""async () => {
                    const area = document.querySelector("#desk-offers").parentElement;
                    const result = await axe.run(area);
                    return result.violations.filter(v => ["critical","serious"].includes(v.impact))
                        .map(v => [v.id, v.nodes[0].target]);
                }""")
                assert not issues, (width, theme, issues)

        # Every write came from this bank's own window or staff page, in this browser.
        writes = [dict(r, **json.loads(r["detail"])) for r in bank.audit() if r["event"] == "write_request"]
        paths = [w["path"] for w in writes]
        assert paths == ["/holds/check", "/holds", f"/holds/{ref}/approve"], paths
        for w in writes:
            assert w["origin"] == origin and w["result"] == "ok", w
            # Playwright's interception doesn't see Sec-Fetch headers; server.test.ts covers them.
            assert "Chrome" in (w["userAgent"] or ""), w
        assert writes[1]["referer"] == origin + "/bridge/action-bridge", writes[1]
        events = [r["event"] for r in bank.audit() if r["event"] != "write_request"]
        assert events == ["hold_requested", "hold_approved"], events
        assert not chat.errors, chat.errors
        # Other banks were asked but never written to.
        for other in banks:
            if other is not bank:
                assert not [r for r in other.audit() if r["event"] != "write_request"]
        print(f"{width} {name} {'Hinglish' if hinglish else 'English'}: ask 3, reserve 1, approval 0, status 1; "
              f"writes {paths} from {origin} passed")
        page.context.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        for name in CASES:
            run(browser, 1440, name, False)
            run(browser, 390, name, True)
        run(browser, 1024, "Northgate", False)
        browser.close()
