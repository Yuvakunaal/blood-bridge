"""Exercise every site's page-local chat switch in one fresh Chrome profile."""

from playwright.sync_api import sync_playwright

SITES = ("http://127.0.0.1:8090/", "http://localhost:8081/", "http://localhost:8082/", "http://localhost:8083/")


def check(page, url, width):
    page.goto(url)
    group = page.get_by_role("group", name="Assistant reply language")
    en = group.get_by_role("button", name="English")
    mix = group.get_by_role("button", name="Hinglish")
    page.locator(".ns-msg.bot").first.wait_for(state="attached")
    assert en.get_attribute("aria-pressed") == "true"
    before = page.locator("#ns-msgs").inner_text()
    en.focus()
    page.keyboard.press("Tab")
    assert mix.evaluate(
        "b=>document.activeElement===b && getComputedStyle(b).outlineStyle!=='none'"
    )
    page.keyboard.press("Space")
    assert mix.get_attribute("aria-pressed") == "true"
    assert page.locator("#ns-msgs").inner_text() == before
    assert group.evaluate("""g=>{
        const h=g.closest("header"), box=h.getBoundingClientRect()
        const mid=e=>{const r=e.getBoundingClientRect();return r.y+r.height/2}
        return h.scrollWidth<=h.clientWidth+1 && box.right<=innerWidth &&
         [g,h.querySelector('[aria-label=Activity]')].every(e=>Math.abs(mid(e)-mid(h.querySelector('h2')))<3)
    }"""), (url, width)
    # Existing visitors may still have the previous preference in storage.
    page.evaluate("localStorage.setItem('bb.assistant.language', 'Hinglish')")
    page.reload()
    page.locator(".ns-msg.bot").first.wait_for(state="attached")
    assert en.get_attribute("aria-pressed") == "true"
    assert mix.get_attribute("aria-pressed") == "false"
    assert page.locator("#ns-msgs").inner_text() == before, (url, width)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for width in (1440, 1024, 390):
        context = browser.new_context(viewport=dict(width=width, height=900))
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on(
            "console",
            lambda msg: errors.append(msg.text) if msg.type == "error" else None,
        )
        for site in SITES:
            check(page, site, width)
        assert not errors, errors
        print(width, len(SITES), "sites passed")
        context.close()
    browser.close()
