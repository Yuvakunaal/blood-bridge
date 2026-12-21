"""Check the shared activity drawer on both local sites without a model or credentials."""
from playwright.sync_api import sync_playwright


def check(page, theme):
    page.evaluate("theme => document.documentElement.dataset.theme = theme", theme)
    drawer = page.locator("#assistant-activity")
    # Exercise the runtime's markup even on a fresh page with an empty trace.
    drawer.locator("#ns-rows").evaluate("""rows => {
        rows.replaceChildren()
        for (const kind of ['run', 'agent', 'model_call', 'tool_result', 'error']) {
            const row = document.createElement('div')
            row.className = 'ns-row k-' + kind
            const line = document.createElement('div')
            line.className = 'ns-line'
            const tag = document.createElement('span')
            tag.className = 'ns-tag'
            tag.textContent = kind.toUpperCase()
            line.append(tag, kind === 'run' ? 'Check stock' : 'website_get_desk_state')
            row.append(line)
            if (kind === 'tool_result') {
                const pre = document.createElement('pre')
                pre.textContent = JSON.stringify({reference: 'x'.repeat(120)})
                row.append(pre)
            }
            rows.append(row)
        }
    }""")
    drawer.locator(".ns-tbox.leaf").first.evaluate("el => el.classList.add('active')")
    assert drawer.locator(".ns-row").first.is_visible()
    page.evaluate("Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished))")
    failures = drawer.evaluate("""drawer => {
        function luminance(rgb) {
            const [r,g,b] = rgb.match(/\\d+/g).slice(0,3).map(n => n / 255)
                .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
            return .2126*r + .7152*g + .0722*b
        }
        return [...drawer.querySelectorAll('.ns-tbox,.ns-row,.ns-line,pre,#ns-count,#ns-export')]
            .filter(el => {
                const style = getComputedStyle(el)
                let parent = el
                while (getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)')
                    parent = parent.parentElement
                const fg = luminance(style.color)
                const bg = luminance(getComputedStyle(parent).backgroundColor)
                return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05) < 4.5 ||
                    el.scrollWidth > el.clientWidth + 1 ||
                    (el.matches('.ns-row') && style.borderLeftWidth !== '0px')
            }).map(el => el.className || el.tagName)
    }""")
    assert not failures, (page.url, page.viewport_size, theme, failures)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome")
    for url in ("http://127.0.0.1:8090/", "http://localhost:8081/"):
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.goto(url)
        page.locator(".ns-tbox").first.wait_for(state="attached")
        page.locator('[aria-controls="assistant-activity"]').click()
        if "8090" in url:
            flow = page.get_by_role("tab", name="Flow")
            assert flow.get_attribute("aria-selected") == "true"
            for width in (1440, 1024, 390):
                page.set_viewport_size({"width": width, "height": 900})
                drawer = page.locator("#assistant-activity")
                assert abs(drawer.bounding_box()["width"] - (width if width == 390 else width / 2)) < 2
                assert drawer.evaluate("d => d.scrollWidth <= d.clientWidth")
                assert drawer.get_by_role("button", name="Hillview", exact=False).is_visible()
            flow.press("ArrowRight")
            assert page.get_by_role("tab", name="Log").get_attribute("aria-selected") == "true"
        page.locator(".ns-devtoggle").click()
        for width in (1440, 1024, 390):
            page.set_viewport_size({"width": width, "height": 900})
            for theme in ("light", "dark"):
                check(page, theme)
        assert not errors, errors
        print(url, "passed")
        page.close()
    browser.close()
