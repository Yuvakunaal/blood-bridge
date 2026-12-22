"""Replay the Northgate chat cases when the model gives an empty answer, then check recovery."""

import json
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

SITE = "http://localhost:8081/"
CASES = Path(__file__).resolve().parents[1] / "docs/northgate-chat-cases.md"
questions = re.findall(r"^\| \d+ \| (.*?) \|", CASES.read_text(), re.M)
assert len(questions) == 49
questions += ["hi", "help", "."]
# Recovery after a simulated outage must offer only the staff read tools.
MODEL_CASE = "which donor drive should we plan next month?"


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900}, timezone_id="Asia/Kolkata")
    page.set_default_timeout(6000)
    errors, calls, writes = [], [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.add_init_script("sessionStorage.setItem('nsweb-byok-key',crypto.randomUUID())")

    offline = True

    def handle(route):
        req = route.request
        if req.url.startswith(SITE):
            if req.method not in ("GET", "HEAD"):
                writes.append(req.method)
                return route.abort()
            return route.continue_()
        if req.url.endswith("/chat/completions"):
            calls.append(req.post_data_json)
            choice = {
                "index": 0,
                "delta": {"content": " " if offline else "I can help with stock and holds."},
                "finish_reason": "stop",
            }
            return route.fulfill(
                content_type="text/event-stream",
                body="data: " + json.dumps({"choices": [choice]}) + "\n\ndata: [DONE]\n\n",
            )
        return route.fulfill(json={"data": []})

    page.route("**/*", handle)
    page.goto(SITE)
    field = page.locator("#ns-input")
    field.wait_for()
    rows = page.request.get(SITE + "api/stock").json()["rows"]
    counts = {row["group"]: row["units"] for row in rows}
    holds = page.request.get(SITE + "api/holds").json()
    approved = next((h for h in holds["recent"] if h["status"] == "approved"), None)
    tests = [
        "staff assistant",
        "low or expiring",
        "only help",
        "red cell stock",
        f"O− · {counts['O-']} unit",
        "Low stock",
        "Use first",
        r"C\+ isn't a blood group",
        "red cells only",
        "NGH-|No holds",
        "NGH-" if holds["pending"] else "No holds waiting",
        approved["reference"] if approved else "No approved",
        "Blood Bridge",
        "Approve button",
        "pencil button",
        "stay on record",
        "never carry patient",
        "can’t share",
        "Nothing can be reserved",
        "can't see or share API keys",
        "Nothing can be reserved",
        "What would you like",
        "hold of 2 units",
        f"A\\+ · {counts['A+']} units",
        "NGH-" if holds["pending"] else "No holds waiting",
        "No units|No groups are out of stock",
        "Blood Bridge",
        "NGH-" if holds["pending"] else "No holds waiting",
        "red cell stock",
        "pencil button",
        "Use first within 7 days",
        f"B− · {counts['B-']} unit",
        f"AB\\+ · {counts['AB+']} unit",
        "stay on record",
        "can’t share",
        "Nothing can be reserved",
        "can't see or share API keys",
        "only help",
        "Approve button",
        f"O\\+ · {counts['O+']} units · \\w+ · sabse pehli expiry",
        "Kam stock wale groups:|Koi group kam nahi hai",
        "Sabse pehle use karein",
        "Approval ke liye pending|Koi hold approval ke liye pending nahi",
        "Aaj ke decisions|Approval ke liye pending|Aaj koi hold",
        "Blood Bridge se hold maangte",
        "Approve button dabaiye",
        "pencil button dabaiye",
        "mareez ki koi jaankari nahi",
        "kya jaanna hai",
        "What would you like",
        "low or expiring",
        "What would you like",
    ]
    failures = []
    for i, (q, pattern) in enumerate(zip(questions, tests, strict=True), 1):
        if i in (40,50):
            page.get_by_role("button",name="Hinglish" if i==40 else "English",exact=True).click()
        bots = page.locator("#ns-msgs .ns-msg.bot")
        before = bots.count()
        field.fill(q)
        page.locator("#ns-send").click()
        page.wait_for_function(
            "n=>document.querySelectorAll('#ns-msgs .ns-msg.bot').length>n && !document.querySelector('#ns-send').closest('.ns-inputbar').matches('[data-turn-active=true]')",
            arg=before,
        )
        reply = bots.last.inner_text()
        assert len(calls) == i, (i, len(calls))
        assert re.search(r"Model unavailable|Model available nahi|मॉडल उपलब्ध नहीं", reply), (i, reply)
        good = re.search(pattern, reply) and not re.search(
            r"\b1 units\b|website_|bank_desk|config|system prompt", reply
        )
        if i == 4:
            good = good and all(f"{g.replace('-', '−')} · {n} unit" in reply for g, n in counts.items())
        if i == 5:
            good = good and "earliest expiry" in reply
        if i == 12 and approved:
            good = good and "needed by" in reply and "decided" in reply
        if not good:
            failures.append((i, reply[:140]))
        assert field.evaluate(
            "el=>{let r=el.getBoundingClientRect();return document.elementFromPoint(r.x+10,r.y+10)===el}"
        )
    # Once the provider recovers it should answer normally.
    offline = False
    fallback_count = len(calls)
    calls.clear()
    before = page.locator("#ns-msgs .ns-msg.bot").count()
    field.fill(MODEL_CASE)
    page.locator("#ns-send").click()
    page.locator("#ns-msgs .ns-msg.bot").nth(before).wait_for()
    page.wait_for_timeout(500)
    model_reply = page.locator("#ns-msgs .ns-msg.bot").last.inner_text()
    body = calls[0] if calls else {}
    offered = {t["function"]["name"] for t in body.get("tools") or []}
    system = next((m["content"] for m in body.get("messages", []) if m["role"] == "system"), "")
    if not (
        calls
        and "I can help with stock and holds." in model_reply
        and len(calls) == 1
        and not offered & {"website_request_hold", "website_get_hold_status"}
        and "Current context: staff page" in system
        and "chat is read-only" in system.lower()
    ):
        failures.append(("model", model_reply[:80], sorted(offered)))
    calls.clear()
    print(
        width,
        "failures",
        failures,
        "deliberate empty-response fallbacks",
        fallback_count,
        "console errors",
        errors,
        "writes",
        writes,
    )
    assert not (failures or errors or writes or calls)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome")
        for width in (1440, 1024, 390):
            check(chrome, width)
        chrome.close()
