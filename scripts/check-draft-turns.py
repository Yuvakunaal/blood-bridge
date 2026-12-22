"""Exercise the real browser runner with a simulated streaming model, without credentials."""
import json
from playwright.sync_api import sync_playwright

DESK = "http://127.0.0.1:8090/"
PROMPTS = [
    "Draft an urgent request for 2 units of A negative red cells, needed by 23:00 today.",
    "need 2 units A neg by 11pm",
    "urgent: 2 A- red cells tonight 23:00",
    "Please prepare a request for two A negative units by eleven tonight, urgent.",
    "By 23:00 we need two units of A-negative blood, urgent.",
]


def respond(route, name, args):
    delta = {"role": "assistant"}
    if name:
        delta["tool_calls"] = [dict(index=0, id="call_" + name, type="function",
                                    function=dict(name=name, arguments=json.dumps(args)))]
    else:
        delta["content"] = "Saved successfully."
    choice = dict(index=0, delta=delta, finish_reason="tool_calls" if name else "stop")
    route.fulfill(content_type="text/event-stream",
                  body="data: " + json.dumps(dict(choices=[choice])) + "\n\ndata: [DONE]\n\n")


def check(browser, prompt, omit=False):
    page = browser.new_page(timezone_id="Asia/Kolkata")
    page.clock.set_fixed_time("2026-12-18T12:00:00+05:30")
    page.set_default_timeout(7000)
    page.add_init_script("sessionStorage.setItem('nsweb-byok-key', crypto.randomUUID())")
    calls = []

    def model(route):
        if route.request.url.startswith(DESK):
            return route.continue_()
        if not route.request.url.endswith("/chat/completions"):
            return route.fulfill(json={"data": [{"id": "gemini-3.5-flash-lite"}]})
        body = route.request.post_data_json
        if not body.get("tools"):
            return respond(route, None, {})
        assert any(prompt in m["content"] or "Urgent" in m["content"] for m in body["messages"] if m["role"] == "user")
        calls.append(len(calls))
        if not any(m["role"] == "tool" for m in body["messages"]):
            return respond(route, "website_get_desk_state", {})
        assert "website_draft_request" in [t["function"]["name"] for t in body["tools"]]
        if omit:
            return respond(route, None, {})
        return respond(route, "website_draft_request", dict(
            group="A neg", units=2, urgency="urgent", neededBy="2026-12-18T23:00:00+05:30"))

    page.route("**/*", model)
    page.goto(DESK)
    page.locator("#ns-input").fill(prompt)
    page.locator("#ns-send").click()
    page.locator('.ns-inputbar[data-turn-active="false"]').wait_for(state="attached")
    reply = page.locator("#ns-msgs .ns-msg.bot").last.inner_text()
    assert len(calls) == 2, (calls, reply)
    if not omit and "urgent" not in prompt.lower():
        assert "How urgent" in reply, reply
        page.locator("#ns-input").fill("Urgent")
        page.locator("#ns-send").click()
        page.locator('.ns-inputbar[data-turn-active="false"]').wait_for(state="attached")
        reply = page.locator("#ns-msgs .ns-msg.bot").last.inner_text()
    if omit:
        assert "I didn't save a draft" in reply and "Saved successfully" not in reply, reply
        assert page.get_by_text("No request yet", exact=True).count()
    else:
        assert "Draft saved (version 1)" in reply, reply
        assert page.get_by_label("Patient blood group").input_value() == "A-"
        assert "from A− and O−, in that order." in page.locator("body").inner_text()
        assert not page.get_by_text("Not saved yet").count()
    assert not page.locator(".ns-consent").count()
    page.close()


def check_sequence(browser, width, decision, separate=False):
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.set_default_timeout(7000)
    page.add_init_script("sessionStorage.setItem('nsweb-byok-key', crypto.randomUUID())")
    errors, calls, contacts = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    def model(route):
        url = route.request.url
        if url.startswith("http://localhost:8081/"):
            contacts.append(1)
            return route.continue_()
        if url.startswith(DESK):
            return route.continue_()
        if not url.endswith("/chat/completions"):
            return route.fulfill(json={"data": [{"id": "gemini-3.5-flash-lite"}]})
        body = route.request.post_data_json
        if not body.get("tools"):
            return respond(route, None, {})
        tools = [t["function"]["name"] for t in body["tools"]]
        results = [m for m in body["messages"] if m["role"] == "tool"]
        name, args = "website_get_desk_state", {}
        if "website_get_stock" in tools:
            name, args = "website_get_stock", {"group": "O-"}
        elif results:
            state = json.loads(results[0]["content"])["result"]
            if "website_sign_off_request" in tools:
                name, args = "website_sign_off_request", {"expectedVersion": state["version"]}
            elif state["status"] == "empty":
                from datetime import datetime, timedelta, timezone
                name, args = "website_draft_request", dict(group="O-", units=2, urgency="urgent",
                    neededBy=(datetime.now(timezone.utc)+timedelta(hours=2)).isoformat(timespec="seconds"))
            elif state["status"] == "draft":
                name, args = "request_signoff", {"request": "Review the saved draft."}
            elif len(results) == 1:
                name, args = "website_compatible_groups", {"group": "O-"}
            else:
                name, args = "northgate_blood_centre", {"request": "O- units, expiry and last update?"}
        assert name in tools, (name, tools)
        calls.append(name)
        respond(route, name, args)

    def send(text):
        page.locator("#ns-input").fill(text)
        page.locator("#ns-send").click()

    def finished():
        page.locator('.ns-inputbar[data-turn-active="false"]').wait_for(state="attached")

    page.route("**/*", model)
    page.goto(DESK)
    draft = "Draft an urgent request for two O- units needed in two hours"
    send(draft if separate else draft + ", sign off and ask Northgate for stock.")
    if separate:
        finished()
        assert not page.locator(".ns-consent").count()
        send("Sign it off")
    dialog = page.get_by_role("dialog")
    dialog.wait_for()
    assert not contacts and not page.locator(".ns-consent").count()
    dialog.get_by_role("button", name="Keep editing" if decision == "cancel" else "Sign off request").click()
    if decision != "cancel":
        if separate:
            finished()
            send("Ask Northgate for stock")
        page.locator(".ns-consent-actions").wait_for()
        assert not contacts
        assert "Northgate Blood Centre" in page.locator(".ns-consent").last.inner_text()
        page.get_by_role("button", name=decision, exact=True).click()
    finished()
    card = page.locator("#desk-offers").get_by_role("region", name="Northgate Blood Centre")
    if decision == "Allow":
        assert contacts and "Northgate Blood Centre" in page.locator("#desk-offers").inner_text()
        # Single-bank answers are distinct from the comparison board.
        send("Ask banks")
        for bank in ("Northgate", "Riverside", "Hillview"):
            consent = page.locator(".ns-consent").filter(has=page.locator(".ns-consent-actions"))
            consent.first.wait_for()
            assert bank in consent.first.inner_text(), consent.first.inner_text()
            consent.first.get_by_role("button", name="Allow" if bank == "Northgate" else "Decline", exact=True).click()
        finished()
        assert card.is_visible()
        assert card.get_by_text("Available", exact=True).is_visible()
    else:
        assert not contacts and not card.count()
    assert not errors, errors
    print(width, "separate" if separate else "combined", decision, len(calls), "model calls")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome")
        for text in PROMPTS:
            check(chrome, text)
        check(chrome, PROMPTS[0], omit=True)
        for width in (1440, 1024, 390):
            check_sequence(chrome, width, "Allow")
        check_sequence(chrome, 1440, "cancel")
        check_sequence(chrome, 1440, "Decline")
        check_sequence(chrome, 1440, "Decline", separate=True)
        chrome.close()
        print("Five model drafts and one omitted save passed")
