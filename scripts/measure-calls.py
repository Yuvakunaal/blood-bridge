"""Count model calls per turn on the real page, with a stand-in model and no credentials.

The stand-in always takes the shortest valid path, so the counts measure how many times
the page itself asks a model: draft, sign-off, the Northgate stock turn, reserving 2
units (Northgate's agent and window included) and checking the hold after Northgate
staff approve it. Run with both sites up (pnpm local, or both dev servers and
pnpm dev:bank:api), using the disposable in-memory test database:

    python3 scripts/measure-calls.py
"""
import json
import sys
from isolated_bank import API,isolated_bank
from datetime import datetime, timedelta, timezone

from playwright.sync_api import sync_playwright

DESK = "http://127.0.0.1:8090/"
BANK = "http://localhost:8081/"
IST = timezone(timedelta(hours=5, minutes=30))


def needed_by_text(now):
    """A needed-by 4 hours ahead, in the words a coordinator types. "In 4 hours" reads
    the same at any hour; "03:00 tomorrow" just after midnight makes the desk ask which
    day is meant, by design."""
    return "in 4 hours", (now + timedelta(hours=4)).replace(second=0, microsecond=0)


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


def plan(body, needed_iso):
    tools = {t["function"]["name"] for t in body.get("tools") or []}
    done, said = receipts(body)
    said = said.lower()
    if not tools:  # Northgate's front agent's reply, from its action's result
        return text("Northgate: done.")
    if tools & {"stock_checker", "website_request_hold", "website_get_hold_status"}:  # Northgate's front agent
        # Code runs its tool; its model writes the answer to the desk from the result.
        if done:
            return text("Northgate: done. " + json.dumps(list(done))[:80])
        return text("Northgate could not run its tool.")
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
    if "reserve" in said or "hold status" in said:
        purpose = "reserve" if "reserve" in said else "status"
        if "website_prepare_hold" not in done:
            return tool("website_prepare_hold", {"purpose": purpose})
        prepared = done["website_prepare_hold"] or {}
        if prepared.get("ok") and "northgate_blood_centre" not in done:
            return tool("northgate_blood_centre", {"request": prepared["request"]})
        return text("Done.")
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
        return tool("website_draft_request", dict(group="O positive", units=2, urgency="urgent", neededBy=needed_iso))
    return text("Draft saved.")


def main(language, switch=False, seconds=False):
    """The full flow with the reply switch on `language`; `switch` changes it between
    reserve and status. With `seconds`, the needed-by is the model's own "now + 3 h",
    seconds and all, as when code can't read the time ("3 hours")."""
    now = datetime.now(IST)
    words, at = needed_by_text(now)
    draft = f"Draft an urgent request for 2 units of O positive red cells, needed by {words}."
    if seconds:
        at = now + timedelta(hours=3)
        draft = "O+ 2 units urgent, 3 hours"
    print(f"== {language}{', switched to English before status' if switch else ''}{', needed-by with seconds' if seconds else ''}")
    turns = [
        ("draft", draft),
        ("sign-off", "Sign off the request."),
        ("northgate", "Ask Northgate for compatible stock and rank the offers."),
        ("reserve", "Reserve 2 units at Northgate."),
        ("status", "Check hold status"),
    ]
    counts, errors = {}, []
    with isolated_bank() as bank,sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        context = browser.new_context(service_workers="block",timezone_id="Asia/Kolkata", viewport={"width": 1440, "height": 900})
        page = context.new_page()
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.add_init_script("sessionStorage.setItem('nsweb-byok-key', crypto.randomUUID())")
        calls = []

        def route(r):
            url = r.request.url
            if url.startswith(API):
                return bank.handle(r)
            if (url.startswith(BANK) or url.startswith(DESK)) and r.request.method not in ("GET","HEAD"):
                return r.abort()
            if url.startswith(DESK) or url.startswith(BANK):
                return r.continue_()
            if url.endswith("/chat/completions"):
                calls.append(url)
                return r.fulfill(content_type="text/event-stream", body=sse(plan(r.request.post_data_json, at.isoformat())))
            if url.endswith("/models"):
                return r.fulfill(json={"data": [{"id": "gemini-3.5-flash-lite"}]})
            return r.fulfill(status=404, body="")

        context.route("**/*", route)
        popups = []
        context.on("page", lambda pg: popups.append(pg))
        page.goto(DESK)
        page.wait_for_selector("#ns-input", state="attached")
        page.get_by_role("button", name=language, exact=True).click()
        for name, message in turns:
            if name == "status":
                assert page.get_by_role("button",name="Check hold status", exact=True).count()
                assert not page.get_by_role("button",name="Reserve 2 units at Northgate").count()
                if switch:
                    page.get_by_role("button", name="English", exact=True).click()
                ref=page.evaluate("JSON.parse(sessionStorage.getItem('blood-bridge.desk.v1')).hold.reference")
                print("test staff approved:",bank.approve(ref))
            calls.clear()
            page.evaluate("(m) => { const i = document.querySelector('#ns-input'); i.value = m; i.dispatchEvent(new Event('input', {bubbles: true})); }", message)
            page.locator("#ns-send").click(force=True)
            for _ in range(300):
                if page.locator('[role="dialog"] button:has-text("Sign off request")').count():
                    page.locator('[role="dialog"] button:has-text("Sign off request")').click()
                if page.locator('.ns-consent button[data-d="allow"]').count():
                    page.locator('.ns-consent button[data-d="allow"]').click()
                if page.locator('.ns-action-window button[data-d="open"]').count():
                    page.locator('.ns-action-window button[data-d="open"]').click()
                for popup in list(popups):
                    if not popup.is_closed() and popup.get_by_role("button", name="Confirm hold").count():
                        popup.get_by_role("button", name="Confirm hold").click()
                        popups.remove(popup)
                if page.evaluate("document.querySelector('.ns-inputbar').dataset.turnActive === 'false'"):
                    break
                page.wait_for_timeout(100)
            page.wait_for_timeout(500)
            reply = page.locator("#ns-msgs .ns-msg.bot").last.inner_text()
            counts[name] = len(calls)
            print(f"{name:10} {len(calls)} model calls   reply: {reply[-200:]!r}")
        hold = page.evaluate("JSON.parse(sessionStorage.getItem('blood-bridge.desk.v1')).hold")
        # Approved is final: the chips drop Check hold status, and Reserve stays hidden.
        assert not page.get_by_role("button", name="Check hold status", exact=True).count()
        assert not page.get_by_role("button", name="Reserve 2 units at Northgate").count()
        print("desk hold:", json.dumps(hold)[:200])
        browser.close()
    print("console errors:", errors or "none")
    print(json.dumps(counts))
    return not errors and len(bank.created)==0 and all(n <= 4 for n in counts.values()) and hold and hold["status"] == "approved"


if __name__ == "__main__":
    runs = [("Hinglish", True, False), ("English", False, False), ("Hinglish", False, False),
            ("Hinglish", True, True), ("English", False, True)]
    sys.exit(0 if all([main(*run) for run in runs]) else 1)
