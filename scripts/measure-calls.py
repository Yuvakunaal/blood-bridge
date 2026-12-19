"""Count model calls per turn on the real page, with a stand-in model and no credentials.

The stand-in always takes the shortest valid path, so the counts measure how many times
the page itself asks a model: draft, sign-off and the Northgate turn (Northgate's own
agent included). Run with both dev servers up:  python3 scripts/measure-calls.py
"""
import json
import sys
from playwright.sync_api import sync_playwright

DESK = "http://127.0.0.1:8090/"
TURNS = [
    ("draft", "Draft an urgent request for 2 units of O negative red cells, needed by 23:00 today."),
    ("sign-off", "Sign off the request."),
    ("northgate", "Ask Northgate for compatible stock and rank the offers."),
]


def sse(message):
    choice = dict(index=0, delta=message, finish_reason="tool_calls" if "tool_calls" in message else "stop")
    return "data: " + json.dumps(dict(choices=[choice])) + "\n\ndata: [DONE]\n\n"


def tool(name, args):
    return {"role": "assistant", "tool_calls": [dict(index=0, id="call_" + name, type="function",
            function=dict(name=name, arguments=json.dumps(args)))]}


def text(content):
    return {"role": "assistant", "content": content}


def receipts(body):
    """Tool results since the last user message, by tool name."""
    msgs = body["messages"]
    last_user = max(i for i, m in enumerate(msgs) if m["role"] == "user")
    out = {}
    for m in msgs[last_user + 1:]:
        if m["role"] == "tool":
            name = m.get("name") or (m.get("tool_call_id") or "").removeprefix("call_")
            try:
                out[name] = json.loads(m["content"]).get("result")
            except Exception:
                out[name] = m["content"]
    return out, next(m["content"] for m in reversed(msgs) if m["role"] == "user")


def plan(body):
    tools = {t["function"]["name"] for t in body.get("tools") or []}
    done, said = receipts(body)
    said = said.lower()
    if "stock_checker" in tools:  # Northgate's front agent: ask its stock agent
        return tool("stock_checker", {"request": said}) if "stock_checker" not in done else text("Stock listed.")
    if "website_get_stock" in tools:  # Northgate's own agent
        return tool("website_get_stock", {}) if "website_get_stock" not in done else text("Stock listed.")
    if "website_sign_off_request" in tools and "website_draft_request" not in tools:  # request_signoff
        if "website_get_desk_state" not in done:
            return tool("website_get_desk_state", {})
        if "website_sign_off_request" not in done:
            return tool("website_sign_off_request", {"expectedVersion": done["website_get_desk_state"]["version"]})
        return text("Signed off.")
    if "website_get_desk_state" not in done:
        return tool("website_get_desk_state", {})
    desk = done["website_get_desk_state"] or {}
    if "sign off" in said:
        return tool("request_signoff", {"request": "Sign off the saved draft."}) if "request_signoff" not in done else text("Signed off.")
    if "northgate" in said:
        if "website_compatible_groups" not in done:
            return tool("website_compatible_groups", {"group": desk["request"]["recipient"]})
        if "northgate_blood_centre" not in done:
            donors = ", ".join(done["website_compatible_groups"]["donors"])
            return tool("northgate_blood_centre", {"request": f"Red cells {donors}: units, earliest expiry, last update?"})
        if "website_rank_offers" not in done:
            return tool("website_rank_offers", {})
        return text("Ranked.")
    if "website_draft_request" not in done:
        return tool("website_draft_request", dict(group="O negative", units=2, urgency="urgent",
                                                  neededBy=desk["now"]["iso"][:11] + "23:00:00" + desk["now"]["iso"][19:]))
    return text("Draft saved.")


def main():
    counts = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(timezone_id="Asia/Kolkata", viewport={"width": 1440, "height": 900})
        page.clock.set_fixed_time("2026-12-18T12:00:00+05:30")
        page.add_init_script("sessionStorage.setItem('nsweb-byok-key', crypto.randomUUID())")
        calls = []

        def route(r):
            url = r.request.url
            if url.startswith(DESK) or url.startswith("http://localhost:8081"):
                return r.continue_()
            if url.endswith("/chat/completions"):
                calls.append(url)
                return r.fulfill(content_type="text/event-stream", body=sse(plan(r.request.post_data_json)))
            if url.endswith("/models"):
                return r.fulfill(json={"data": [{"id": "gemini-3.5-flash-lite"}]})
            return r.fulfill(status=404, body="")

        page.context.route("**/*", route)
        page.goto(DESK)
        page.wait_for_selector("#ns-input", state="attached")
        for name, message in TURNS:
            calls.clear()
            page.evaluate("(m) => { const i = document.querySelector('#ns-input'); i.value = m; i.dispatchEvent(new Event('input', {bubbles: true})); }", message)
            page.locator("#ns-send").click(force=True)
            for _ in range(200):
                if page.locator('[role="dialog"] button:has-text("Sign off request")').count():
                    page.locator('[role="dialog"] button:has-text("Sign off request")').click()
                if page.locator('.ns-consent button[data-d="allow"]').count():
                    page.locator('.ns-consent button[data-d="allow"]').click()
                if page.evaluate("document.querySelector('.ns-inputbar').dataset.turnActive === 'false'") and calls:
                    break
                page.wait_for_timeout(100)
            page.wait_for_timeout(500)
            reply = page.locator("#ns-msgs .ns-msg.bot").last.inner_text()
            counts[name] = len(calls)
            print(f"{name:10} {len(calls)} model calls   reply: {reply[:110]!r}")
        state = page.evaluate("JSON.parse(sessionStorage.getItem([...Object.keys(sessionStorage)].find((k) => k.includes('desk')) || 'null'))")
        browser.close()
    print(json.dumps(counts))
    return counts


if __name__ == "__main__":
    sys.exit(0 if main() else 1)
