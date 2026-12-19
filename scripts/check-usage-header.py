"""Check the assistant controls in Chrome without making model requests."""
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for origin in sys.argv[1:] or ["http://127.0.0.1:8090/", "http://localhost:8081/"]:
        page = browser.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(origin)
        pill = page.get_by_role("button", name="API usage", exact=False)
        pill.wait_for()
        for width in (1440, 1024, 390):
            page.set_viewport_size({"width":width,"height":900})
            page.evaluate("document.fonts.ready")
            pos = pill.evaluate("""el => Array.from(el.closest('header').querySelectorAll('h2,button'), x => {
                const r=x.getBoundingClientRect(); return Math.round(r.y + r.height/2);
            })""")
            print(origin, width, pos)
            assert max(pos)-min(pos) <= 2
            pill.click()
            page.get_by_text("Last 60 seconds").wait_for()
            page.keyboard.press("Escape")
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors
        page.close()
    browser.close()
