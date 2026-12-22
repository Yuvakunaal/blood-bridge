"""Exercise each built staff site and confirmation UI with disposable API and provider."""

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import socket
import time

from playwright.sync_api import sync_playwright
from site_icons import check_icons
from isolated_bank import isolated_bank

ROOT = Path(__file__).resolve().parents[1]
DESK = "http://127.0.0.1:8090"
TOOLS = {
    "website_" + x
    for x in ("list_holds", "stock_summary", "hold_advice", "stock_edits")
}


def scripted(button):
    button.evaluate("""b=>{
        b.click();
        b.dispatchEvent(new MouseEvent("click",{bubbles:true}));
        b.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
        b.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
        b.form?.requestSubmit();
    }""")


def check(browser, site, width, bank):
    url = site["origins"]["local"] + "/"
    ctx = browser.new_context(
        viewport={"width": width, "height": 900},
        service_workers="block",
        timezone_id="Asia/Kolkata",
    )
    ctx.set_default_timeout(10000)
    errors, calls, writes = [], [], []

    def observe(page):
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on(
            "console",
            lambda msg: errors.append(msg.text) if msg.type == "error" else None,
        )

    def handle(route):
        req = route.request
        if req.url.startswith(bank.api):
            if req.method != "GET":
                writes.append(req.url.removeprefix(bank.api))
            return bank.handle(route)
        if req.url.startswith(url) and req.method == "GET":
            return route.continue_()
        if not req.url.endswith("/chat/completions"):
            return route.fulfill(json={"data": []})
        body = req.post_data_json
        calls.append(1)
        assert {t["function"]["name"] for t in body["tools"]} == TOOLS
        messages = body["messages"]
        system = messages[0]["content"]
        assert ("Reply only in short Hinglish" in system) == mixed
        if messages[-1]["role"] != "tool":
            delta = dict(
                role="assistant",
                tool_calls=[
                    dict(
                        index=0,
                        id="call_summary",
                        type="function",
                        function=dict(name="website_stock_summary", arguments="{}"),
                    )
                ],
            )
        else:
            facts = json.loads(messages[-1]["content"])["result"]
            units = facts["totalUnits"]
            assert units == sum(r["units"] for r in site["seed"]["stock"])
            text = (
                f"Stock mein {units} units hain."
                if mixed
                else f"There are {units} units in stock."
            )
            delta = dict(role="assistant", content=text)
        choice = dict(
            index=0,
            delta=delta,
            finish_reason="tool_calls" if "tool_calls" in delta else "stop",
        )
        return route.fulfill(
            content_type="text/event-stream",
            body="data: " + json.dumps(dict(choices=[choice])) + "\n\ndata: [DONE]\n\n",
        )

    ctx.on("page", observe)
    ctx.route("**/*", handle)
    page = ctx.new_page()
    page.add_init_script("sessionStorage.setItem('nsweb-byok-key',crypto.randomUUID())")
    page.goto(url)
    check_icons(page)

    assert site["name"] in page.title()
    assert site["address"] in page.locator("body").inner_text()
    switch = page.get_by_role("switch", name="Break it", exact=False)
    assert switch.count() == int(site["id"] == "hillview")
    if site["id"] == "hillview":
        assert not switch.is_checked()
    assert (
        page.evaluate(
            "getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim().toLowerCase()"
        )
        == site["accent"].lower()
    )
    manifest = page.request.get(url + "agent-manifest.json").json()
    assert manifest["networks"][0]["name"] == site["networkName"]
    assert manifest["networks"][0]["front_man"] == site["agentName"]
    assert manifest["theme"]["primary"] == site["accent"]
    assert (
        site["networkName"] in page.request.get(url + "links.json").json()["networks"]
    )
    for mixed in (False, True):
        calls.clear()
        page.get_by_role(
            "button", name="Hinglish" if mixed else "English", exact=True
        ).click()
        bots = page.locator("#ns-msgs .ns-msg.bot")
        before = bots.count()
        page.locator("#ns-input").fill("How many units are in stock in total?")
        page.locator("#ns-send").click()
        page.wait_for_function(
            """n=>document.querySelectorAll('#ns-msgs .ns-msg.bot').length>n &&
            document.querySelector('.ns-inputbar').dataset.turnActive==='false'""",
            arg=before,
        )
        reply = bots.last.inner_text()
        assert len(calls) == 2 and ("hain" if mixed else "in stock") in reply, (
            calls,
            reply,
        )
    assert not writes
    # Exercise the built bank action directly. Desk-to-bank consent is tested separately.
    popup = ctx.new_page()
    popup.goto(url + "404.html")
    need = (datetime.now(timezone.utc) + timedelta(hours=2)).replace(
        second=0, microsecond=0
    )
    popup.evaluate(
        """async args=>{
        document.body.replaceChildren();
        const {ACTIONS}=await import('/bridge/bridge-actions.js');
        const action=ACTIONS.find(a=>a.name==='request_hold');
        if(action.callerOrigins.join()!==args.origin)throw Error("Wrong caller");
        window.result=action.execute(args.request,{callerOrigin:args.origin});
    }""",
        dict(
            origin=DESK,
            request=dict(
                group="O-", units=1, neededBy=need.isoformat(), requestRef="BB-ABC123"
            ),
        ),
    )
    confirm = popup.get_by_role("button", name="Confirm hold")
    confirm.wait_for()
    assert site["name"] in popup.title()
    scripted(confirm)
    popup.wait_for_timeout(250)
    assert writes == ["holds/check"], writes
    confirm.click()
    receipt = popup.evaluate("window.result")
    ref = receipt["reference"]
    assert ref.startswith(site["holdPrefix"] + "-") and ref in bank.created
    approve = page.get_by_role("button", name="Approve " + ref)
    approve.wait_for()
    scripted(approve)
    final = page.get_by_role("button", name="Approve hold", exact=True)
    assert not final.count()
    approve.click()
    final.wait_for()
    scripted(final)
    page.wait_for_timeout(250)
    assert writes == ["holds/check", "holds"], writes
    for screen in (page, popup):
        assert screen.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # The same hold open for a decision in a second tab.
    second = ctx.new_page()
    second.goto(url)
    second.get_by_role("button", name="Reject " + ref).click()
    stale = second.get_by_role("dialog")
    stale.wait_for()
    with page.expect_response(lambda res: res.url.endswith("/approve")) as result:
        final.click()
    assert result.value.json()["hold"]["status"] == "approved"
    assert (
        writes == ["holds/check", "holds", "holds/" + ref + "/approve"] and not errors
    ), (writes, errors)
    stale.wait_for(state="hidden")
    second.get_by_text(f"Hold {ref} is already approved").wait_for()
    assert not second.get_by_role("button", name="Approve " + ref).count()
    assert writes[-1].endswith("/approve") and len(writes) == 3, writes
    second.close()
    refill = page.get_by_role("button", name="Refill sample stock")
    refill.click()
    page.get_by_role("button", name="Cancel", exact=True).click()
    assert "refill" not in writes
    refill.click()
    confirm = page.get_by_role("button", name="Confirm refill")
    scripted(confirm)
    assert "refill" not in writes
    confirm.click()
    page.get_by_text("Sample stock refilled.", exact=True).wait_for()
    refill.click()
    confirm.click()
    page.get_by_text("Please try again at", exact=False).wait_for()
    assert writes.count("refill") == 2 and not errors, (writes, errors)
    ctx.close()
    print(site["id"], width, "passed, two calls per staff question, no console errors")


def check_tabs(p, site, bank, announced):
    """A decision in one tab closes the same hold's open dialog in another, without the
    15 s timer. Playwright normally keeps every tab "visible and focused", so this drives a
    Chrome with no emulation, where switching tabs is a real focus and visibility change.

    announced=False cuts the channel between tabs, so only the switch can refresh.
    announced=True never switches back, so only the channel can."""
    url = site["origins"]["local"] + "/"
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    chrome = p.chromium.launch(channel="chrome", args=[f"--remote-debugging-port={port}"])
    browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", no_defaults=True)
    ctx = browser.contexts[0]
    ctx.set_default_timeout(10000)
    ctx.route(bank.api + "**", bank.handle)
    # No 15 s timer, so nothing below can pass by waiting for it.
    ctx.add_init_script("""const every=window.setInterval;
        window.setInterval=(f,ms,...a)=>ms===15000?0:every(f,ms,...a);
        window.seen=[];
        window.addEventListener('focus',()=>seen.push('focus'));
        document.addEventListener('visibilitychange',()=>seen.push(document.visibilityState));""")
    if not announced:
        ctx.add_init_script("delete window.BroadcastChannel")
    need = (datetime.now(timezone.utc) + timedelta(hours=2)).replace(second=0, microsecond=0)
    held = bank.request(
        "holds",
        "POST",
        json.dumps(
            dict(
                group="O-",
                units=1,
                neededBy=need.isoformat().replace("+00:00", "Z"),
                requestRef="BB-ABC123",
                callerOrigin=DESK,
            )
        ),
        {"origin": url[:-1], "sec-fetch-site": "same-origin"},
    )
    ref = held["data"]["hold"]["reference"]
    errors, tabs = [], []
    for _ in range(2):
        tab = ctx.new_page()
        tab.on("pageerror", lambda exc: errors.append(str(exc)))
        tab.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        tab.goto(url)
        tabs.append(tab)
    first, second = tabs
    dialog = second.get_by_role("dialog", name=f"Approve hold {ref}?")
    second.bring_to_front()
    second.get_by_role("button", name="Approve " + ref).click()
    dialog.wait_for()
    first.bring_to_front()
    second.wait_for_function("()=>document.visibilityState==='hidden'", polling=50)
    first.get_by_role("button", name="Approve " + ref).click()
    second.evaluate("seen.length=0")
    first.get_by_role("button", name="Approve hold", exact=True).click()
    first.get_by_text(f"Hold {ref} approved").wait_for()
    if not announced:
        first.wait_for_timeout(500)
        assert dialog.count() == 1, "Nothing should have told the hidden tab yet"
        second.bring_to_front()
    started = time.monotonic()
    dialog.wait_for(state="detached", timeout=3000)
    took = time.monotonic() - started
    seen = second.evaluate("seen")
    assert ("visible" in seen and "focus" in seen) if not announced else not seen, seen
    second.get_by_text(f"Hold {ref} is already approved").wait_for()
    assert not second.get_by_role("button", name="Approve " + ref).count()
    approved = [entry for entry in bank.audit() if entry["event"] == "hold_approved"]
    assert len(approved) == 1 and not errors, (approved, errors)
    browser.close()
    chrome.close()
    print(site["id"], "second tab", "told" if announced else "switched to", f"dialog closed in {took:.1f} s")


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        for path in sorted((ROOT / "sites").glob("*.json")):
            site = json.loads(path.read_text())
            if site["kind"] == "bank":
                for width in (1440, 1024, 390):
                    with isolated_bank(site["id"]) as bank:
                        check(browser, site, width, bank)
                for announced in (False, True):
                    with isolated_bank(site["id"]) as bank:
                        check_tabs(p, site, bank, announced)
        browser.close()
