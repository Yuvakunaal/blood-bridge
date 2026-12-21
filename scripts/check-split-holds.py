"""Two real confirmation windows and independent decisions against disposable banks."""

import runpy
from contextlib import ExitStack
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

        def coverage(label, approved):
            area = page.get_by_role("region", name=label + " coverage")
            text = area.inner_text()
            assert f"{approved} of 9" in text and f"{9-approved} still uncovered" in text, text
            assert area.evaluate("el => el.scrollWidth <= el.clientWidth")
            return area

        proposed = coverage("Comparison", 0)
        assert proposed.get_by_role("row", name="Riverside 0 0 8").count() == 1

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
        for label in ("Comparison", "Hold"):
            assert coverage(label, 0).get_by_role("row", name="Riverside 0 8").count() == 1
        banks[1].approve(next(iter(banks[1].created)))
        count, reply = chat.say("Check hold status")
        print(count, reply)
        assert (
            count == 2 and "Riverside approved" in reply and "Northgate staff" in reply
        )
        for label in ("Comparison", "Hold"):
            bar = coverage(label, 8)
            assert bar.get_by_role("row", name="Riverside 8 0").count() == 1
            assert bar.get_by_role("row", name="Northgate 0 1").count() == 1
        page.reload()
        page.wait_for_selector("#ns-send")
        coverage("Hold", 8)
        assert chat.say("Reserve at Riverside")[0] == 0
        assert not chat.errors, chat.errors
        assert "Approved by Riverside" in page.locator("body").inner_text()
        page.close()


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    check(browser, 1440, True)
    for width in (1440, 1024, 390):
        check(browser, width)
    browser.close()
