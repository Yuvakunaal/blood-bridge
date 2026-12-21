"""Browser regression. Run with Python Playwright, Chrome and the desk dev server."""
import json
from playwright.sync_api import sync_playwright

DESK = "http://127.0.0.1:8090"
QUESTION = "Ask Northgate for compatible stock and rank the offers."


def respond(route):
    # A fresh browser, no saved profile, and all external traffic intercepted.
    if route.request.url.startswith(DESK + "/"):
        return route.continue_()
    if not route.request.url.endswith("/chat/completions"):
        return route.fulfill(json={"data": [{"id": "gemini-3.5-flash-lite"}]})
    messages = route.request.post_data_json["messages"]
    instructions = messages[0]["content"]
    assert "website_get_desk_state FIRST" in instructions
    assert "override chat history" in instructions
    assert "without asking for sign-off again" in instructions
    results = [m["content"] for m in messages if m["role"] == "tool"]
    if not results:
        name, args = "website_get_desk_state", {}
    elif len(results) == 1:
        state = json.loads(results[0])["result"]
        assert state["status"] == "signed_off" and state["version"] == 2
        assert state["signedOffAt"]
        name, args = "website_compatible_groups", {"group": state["request"]["recipient"]}
    else:
        assert json.loads(results[1])["result"]["donors"] == ["O-"]
        name = "northgate_blood_centre"
        args = {"request": "O− red cells: units, earliest expiry and last update?"}
    call = dict(index=0, id=f"step{len(results)}", type="function",
                function=dict(name=name, arguments=json.dumps(args)))
    choice = dict(index=0, delta=dict(role="assistant", tool_calls=[call]),
                  finish_reason="tool_calls")
    route.fulfill(content_type="text/event-stream",
                  body="data: " + json.dumps(dict(choices=[choice])) + "\n\ndata: [DONE]\n\n")


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.route("**/*", respond)
    page.add_init_script("sessionStorage.setItem('nsweb-byok-key', crypto.randomUUID())")
    page.goto(DESK)
    page.locator("#ns-input").wait_for()
    assert not page.locator(".ns-settings").evaluate("el => el.open")
    page.get_by_label("Patient blood group").select_option("O-")
    page.get_by_role("button", name="Save request").click()
    page.get_by_role("button", name="Sign off request").press("Enter")
    page.get_by_role("dialog").get_by_role("button", name="Sign off request").click()
    page.evaluate("""__nsweb.engine.history = [
      {role:'user', content:'Draft two units of O-.'},
      {role:'assistant', content:'This draft still needs sign-off.'}]""")
    page.locator("#ns-input").fill(QUESTION)
    page.locator("#ns-send").click()
    page.locator(".ns-consent-actions").wait_for()
    assert "Northgate Blood Centre" in page.locator(".ns-consent").inner_text()
    assert not page.get_by_role("dialog").count()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    page.reload()
    page.locator("#ns-input").wait_for()
    assert page.get_by_label("Patient blood group").input_value() == "O-"
    assert page.get_by_label("Patient blood group").is_disabled()
    if width == 390:
        toggle = page.locator("#desk-request button[aria-expanded]").first
        assert toggle.get_attribute("aria-expanded") == "false"
        toggle.press("Enter")
        assert page.get_by_label("Patient blood group").is_visible()
        toggle.press("Enter")
        assert toggle.evaluate("el => document.activeElement === el")
        assert not page.get_by_label("Patient blood group").is_visible()
    attempts = []
    def busy(route):
        attempts.append(1)
        route.fulfill(status=429, headers={"Retry-After": "0",
            "Access-Control-Expose-Headers": "Retry-After"},
            json={"error": {"message": "synthetic organisation details"}})
    page.route("**/chat/completions", busy)
    # A direct desk turn reaches the provider without a partner consent prompt.
    page.locator("#ns-input").fill("Summarise the request for the shift handover in one line.")
    page.locator("#ns-send").click()
    page.locator(".bb-note-limit").wait_for()
    page.locator('.ns-inputbar[data-turn-active="false"]').wait_for(state="attached")
    assert page.locator(".bb-note-limit").all_inner_texts() == [
        "Your AI provider's limit was reached, so this wasn't answered. Check usage in your provider's "
        "dashboard (for example Google AI Studio or OpenRouter), or switch key in AI model settings."
    ]
    assert len(attempts) == 1, len(attempts)
    assert "synthetic organisation details" not in page.locator("#ns-msgs").inner_text()
    assert "synthetic organisation details" not in page.evaluate(
        "JSON.stringify(__nsweb.trace.events)")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome")
        for size in (1440, 1024, 390):
            check(chrome, size)
            print(size, "passed")
        chrome.close()
