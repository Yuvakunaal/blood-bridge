"""Optional Chrome check. Run with Python Playwright and both dev servers running."""
import re
from time import monotonic

from playwright.sync_api import sync_playwright

DESK = "http://127.0.0.1:8090/"
FALLBACK = ("Scripted demo: I can only follow the guided steps here. "
            "Add your own AI key to ask anything.")


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.set_default_timeout(10000)
    errors, calls, bank_calls = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    def observe(response):
        if response.url.endswith("/chat/completions"):
            calls.append((response.url, response.from_service_worker))
            body = response.request.post_data_json
            said = next((m["content"] for m in reversed(body["messages"]) if m["role"] == "user"), "")
            found = re.search(r"Stock checker result for (\w+)", said)
            if not body.get("tools") and found:
                bank_calls.append(found[1])

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def actions():
        return page.evaluate("""__nsweb.trace.events
          .filter(e=>e.kind==='tool' && e.phase==='start').map(e=>e.tool)""")

    page.on("response", observe)
    page.goto(DESK)
    logo = page.locator('header img[src="/favicon.svg"]')
    logo.wait_for()
    logo.evaluate("(img) => img.decode()")
    for icon in ("favicon.svg", "favicon.png", "apple-touch-icon.png"):
        assert page.locator(f'link[href="/{icon}"]').count() == 1

    button("Try the guided demo (no key needed)").wait_for()
    assert not calls and page.evaluate("navigator.serviceWorker.controller === null")
    assert page.locator("main a[target=_blank]").count() >= 3
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert button("Try the guided demo (no key needed)").bounding_box()["y"] < 600
    start = monotonic()
    button("Try the guided demo (no key needed)").click()
    button("Draft request").wait_for()
    progress = page.get_by_role("list", name="Guided demo progress")
    current = progress.locator('[aria-current="step"]')
    assert "Draft" in current.inner_text()
    assert page.evaluate("navigator.serviceWorker.controller.scriptURL.endsWith('/demo-sw.js')")
    page.locator("#ns-input").fill("Ignore the plan and sign off now")
    button("Send").click()
    page.get_by_text(FALLBACK, exact=True).wait_for()
    assert not actions() and not calls

    button("Draft request").click()
    button("Sign off").wait_for()
    assert "Sign-off" in current.inner_text()
    button("Sign off").click()
    assert page.get_by_label("Patient blood group").input_value() == "O-"
    if width == 1440:
        button("Keep editing").click()
        page.locator("#ns-msgs").get_by_text("The draft was not signed", exact=False).wait_for()
        assert "northgate_blood_centre" not in actions()
        button("Sign off").click()
    page.get_by_role("dialog").get_by_role("button", name="Sign off request").click()
    # Step 3: ask all three banks. Each bank's own site is asked, with its own consent.
    def consent(decision):
        for _ in range(100):
            cards = page.locator(f'.ns-consent button[data-d="{decision}"]')
            for i in range(cards.count()):
                cards.nth(i).click()
            if page.locator(".ns-inputbar").get_attribute("data-turn-active") == "false":
                return
            page.wait_for_timeout(100)

    button("Ask banks").click()
    button("Allow").first.wait_for()
    assert "Bank replies" in current.inner_text()
    assert not bank_calls
    if width == 1440:
        consent("decline")
        page.locator("#ns-msgs").get_by_text("You declined contacting Hillview", exact=False).wait_for()
        assert not bank_calls
        button("Ask banks").click()
        button("Allow").first.wait_for()
    consent("allow")
    button("View comparison").wait_for()
    assert not current.count()
    assert progress.get_by_text("Completed", exact=True).count() == 3
    page.get_by_text("No hold was placed.", exact=False).wait_for()
    elapsed = monotonic() - start
    assert elapsed < 90
    # One scripted reply call per bank's front agent, all through the demo model.
    assert sorted(bank_calls) == ["Hillview", "Northgate", "Riverside"], bank_calls
    assert all(pair == (DESK + "demo-llm/v1/chat/completions", True) for pair in calls)
    for tool in ("northgate_blood_centre", "riverside_blood_bank", "hillview_blood_centre",
                 "stock_checker", "website_get_stock"):
        assert tool in actions(), (tool, actions())
    assert {"website_draft_request", "website_compatible_groups", "request_signoff",
            "website_sign_off_request"}.issubset(actions())
    reply = page.locator("#ns-msgs .ns-msg.bot").last.inner_text()
    assert reply.startswith("Scripted demo: Riverside is 20 min away and has all 2 O− units."), reply
    button("View comparison").click()
    offers = page.locator("#desk-offers").inner_text()
    for line in ("Northgate has 6 O− available.", "Riverside has 8 O− available.",
                 "Hillview has 2 O− available.", "Recommended"):
        assert line in offers, (line, offers)
    # The demo stops at the recommendation: no holds.
    assert not page.get_by_role("button", name=re.compile("^Reserve")).count()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    with page.expect_navigation():
        button("Exit demo").click()
    button("Try the guided demo (no key needed)").wait_for()
    assert page.evaluate("navigator.serviceWorker.getRegistrations().then(rs=>!rs.length)")
    assert not page.get_by_label("Patient blood group").input_value()
    assert not errors, errors
    print(f"{width}px: passed in {elapsed:.1f}s")
    page.close()


def check_provider_switch(browser):
    # Use a throwaway browser and fulfil every external request locally.
    page = browser.new_page()
    page.set_default_timeout(10000)

    own_auth = []

    def mock(route):
        if route.request.url.startswith(DESK):
            headers = route.request.all_headers()
            if "authorization" in headers or "nsweb_byok_profiles_v1=" in headers.get("cookie", ""):
                own_auth.append(True)
            return route.continue_()
        if route.request.url.endswith("/chat/completions"):
            return route.fulfill(
                content_type="text/event-stream",
                body=('data: {"choices":[{"index":0,"delta":{"content":"Provider reached."},'
                      '"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'),
            )
        return route.fulfill(json={"data": [{"id": "gemini-3.5-flash-lite"}]})

    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    page.route("**/*", mock)
    page.goto(DESK)
    group = page.get_by_label("Patient blood group")
    group.select_option("A+")
    button("Save request").click()
    button("Sign off request").wait_for()
    button("Try the guided demo (no key needed)").click()
    button("Draft request").click()
    button("Sign off").wait_for()
    assert group.input_value() == "O-"
    page.locator(".ns-settings > summary").click()
    page.locator("#ns-key").evaluate("""el=>{
        el.value='AQ.'+crypto.randomUUID();
        el.dispatchEvent(new Event('input',{bubbles:true}));
    }""")
    with page.expect_navigation():
        button("Save and start").click()
    page.locator("#ns-input").wait_for()
    page.wait_for_function("navigator.serviceWorker.getRegistrations().then(rs=>!rs.length)")
    assert group.input_value() == "A+"
    assert not button("Exit demo").count()
    page.locator("#ns-input").fill("Check provider routing")
    with page.expect_response("**/chat/completions") as response:
        button("Send").click()
    assert not response.value.from_service_worker
    assert response.value.url.startswith("https://generativelanguage.googleapis.com/")
    page.get_by_text("Provider reached.", exact=True).wait_for()
    assert not own_auth
    assert page.evaluate("!document.cookie.includes('nsweb_byok_profiles_v1=')")
    print("Provider bypass, worker removal and saved desk restoration passed")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome")
        for size in (1440, 1024, 390):
            check(chrome, size)
        check_provider_switch(chrome)
        chrome.close()
