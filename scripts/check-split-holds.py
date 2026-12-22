"""Two real confirmation windows and independent decisions against disposable banks."""

import json
import runpy
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright
from isolated_bank import isolated_bank

ask = runpy.run_path("scripts/check-ask-banks.py")


class SplitChat(ask["Chat"]):
    lose_response = False

    def route(self, r):
        if (
            self.lose_response
            and r.request.url == self.banks[1].api + "holds"
            and r.request.method == "POST"
        ):
            self.lose_response = False
            bank = self.banks[1]
            data = bank.request("holds", "POST", r.request.post_data)["data"]
            assert data["ok"]
            bank.created.add(data["hold"]["reference"])
            # The commit succeeded but the response body could not be read.
            return r.fulfill(body="incomplete")
        return super().route(r)


def check(browser, width, lost=False):
    with ExitStack() as stack:
        banks = [
            stack.enter_context(isolated_bank(name.lower())) for name in ask["names"]
        ]
        chat = SplitChat(browser, width, banks, "split")
        chat.lose_response = lost
        page = chat.page
        page.set_default_timeout(7500)
        calls, reply = chat.say("Ask banks", consent="always")
        print(width, calls, reply)
        assert calls == 3 and "Riverside 8" in reply and "Northgate 1" in reply

        def coverage(approved, pending):
            area = page.get_by_role("region", name="Request coverage")
            assert area.count() == 1
            text = area.get_by_role("status").inner_text()
            assert f"{approved} approved" in text and f"{pending} pending" in text, text
            assert f"{9-approved-pending} still needed" in text and "Covered" not in text
            assert area.evaluate("el => el.scrollWidth <= el.clientWidth")
            return area

        assert not coverage(0, 0).get_by_role("list").count()
        assert page.get_by_text("Best match", exact=True).count() == 1

        def reserve(name, amount, confirm=True):
            before = chat.model.calls
            page.get_by_role(
                "button", name=f"Reserve {amount} at {name}", exact=True
            ).click()
            button = page.locator('.ns-action-window button[data-d="open"]')
            try:
                button.wait_for()
            except Exception:
                print(page.locator("#ns-msgs").inner_text()[-450:], chat.errors)
                raise
            with page.expect_popup() as pop:
                button.click()
            popup = pop.value
            popup.set_viewport_size({"width": width, "height": 900})
            assert popup.url.startswith(
                banks[ask["names"].index(name)].api.split("/api/")[0] + "/"
            )
            popup.get_by_role("button", name="Confirm hold", exact=True).wait_for()
            # The window is open: the desk waits for the visitor, nothing is unresolved.
            panel = page.locator("section").filter(
                has=page.get_by_role("heading", name="Waiting for your confirmation")
            )
            panel.wait_for()
            assert not page.get_by_text("Confirmation unresolved").count()
            panel.get_by_role("button", name="Check hold status", exact=True).click()
            panel.get_by_text(f"{name} has no hold for this request yet").wait_for()
            popup.get_by_role(
                "button", name="Confirm hold" if confirm else "Cancel", exact=True
            ).click()
            count, reply = chat.wait(before, True, "allow")
            print(name, count, reply)
            assert count == int(confirm and not lost)

        reserve("Riverside", 8)
        assert len(banks[1].created) == 1
        if lost:
            assert "Confirmation unresolved" in page.locator("body").inner_text()
            page.reload()
            page.wait_for_selector("#ns-send")
            assert chat.say("Reserve at Riverside")[0] == 0
            count, reply = chat.say("Check hold status")
            print("Recovered", count, reply)
            assert count == 1 and "RVH-AAAAAB" in reply
            assert "Confirmation unresolved" not in page.locator("body").inner_text()
            assert len(banks[1].created) == 1 and not chat.errors, chat.errors
            page.close()
            return
        assert chat.say("Reserve at Riverside")[0] == 0
        reserve("Northgate", 1, False)
        assert not banks[0].created
        reserve("Northgate", 1)
        assert len(banks[0].created) == 1
        legend = coverage(0, 9).get_by_role("list", name="Coverage by bank")
        assert legend.get_by_text("Riverside").is_visible() and "8 pending" in legend.inner_text()
        banks[1].approve(next(iter(banks[1].created)))
        count, reply = chat.say("Check hold status")
        print(count, reply)
        assert (
            count == 2 and "Riverside approved" in reply and "Northgate staff" in reply
        )
        bar = coverage(8, 1)
        assert "8 approved" in bar.get_by_role("listitem").filter(has_text="Riverside").inner_text()
        assert "1 pending" in bar.get_by_role("listitem").filter(has_text="Northgate").inner_text()
        page.reload()
        page.wait_for_selector("#ns-send")
        coverage(8, 1)
        assert chat.say("Reserve at Riverside")[0] == 0
        assert not chat.errors, chat.errors
        assert "Approved by Riverside" in page.locator("body").inner_text()
        page.close()


class ShortChat(SplitChat):
    requested_units = 4


def check_short(browser, width):
    """Every bank together has 2 of the 4 units: hold those and keep showing the gap."""
    with ExitStack() as stack:
        banks = [
            stack.enter_context(isolated_bank(name.lower())) for name in ask["names"]
        ]
        expiry = (datetime.now(timezone.utc) + timedelta(days=9)).date().isoformat()
        for bank, units in zip(banks, (0, 2, 0)):
            body = dict(units=units, earliestExpiry=expiry if units else None)
            saved = bank.request("stock/O-", "PUT", json.dumps(body))["data"]
            assert saved["ok"], saved
        chat = ShortChat(browser, width, banks, "multi")
        page = chat.page
        page.set_default_timeout(7500)
        calls, reply = chat.say("Ask banks", consent="always")
        print(width, calls, reply)
        assert calls == 3 and "Available to hold now: Riverside 2 O" in reply, reply
        assert "2 units still needed" in reply, reply
        assert page.get_by_role("button", name="Reserve 2 at Riverside", exact=True).count() == 2
        # Another amount is refused, never changed to what the bank has.
        assert chat.say("Reserve the 4 available")[0] == 0 and not banks[1].created

        before = chat.model.calls
        box = page.locator("#ns-input")
        box.fill("Reserve the 2 available")
        page.locator("#ns-send").click()
        button = page.locator('.ns-action-window button[data-d="open"]')
        button.wait_for()
        with page.expect_popup() as pop:
            button.click()
        popup = pop.value
        assert "2 units of O" in popup.locator("h1").inner_text()
        popup.get_by_role("button", name="Confirm hold", exact=True).click()
        count, reply = chat.wait(before, True, "allow")
        print(count, reply)
        assert count == 1 and "2 held, 2 still needed." in reply, (count, reply)
        area = page.get_by_role("region", name="Request coverage").get_by_role("status")
        text = area.inner_text()
        assert all(s in text for s in ("0 approved", "2 pending", "2 still needed")), text
        banks[1].approve(next(iter(banks[1].created)))
        # The desk shows the decision by itself: no message, no model call.
        calls, messages = chat.model.calls, page.locator("#ns-msgs .ns-msg").count()
        if width == 390:
            page.wait_for_timeout(2500)
            page.evaluate("window.dispatchEvent(new Event('focus'))")
        area.get_by_text("2 approved").wait_for(timeout=5000 if width == 390 else 20000)
        text = area.inner_text()
        assert all(s in text for s in ("2 approved", "0 pending", "2 still needed")), text
        assert "Approved by Riverside" in page.locator("body").inner_text()
        assert (calls, messages) == (chat.model.calls, page.locator("#ns-msgs .ns-msg").count())
        page.locator('iframe[title="Site action bridge"]').wait_for(state="detached")
        assert "Covered" not in text and not chat.errors, chat.errors
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.close()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    check(browser, 1440, True)
    for width in (1440, 1024, 390):
        check(browser, width)
        check_short(browser, width)
    browser.close()
