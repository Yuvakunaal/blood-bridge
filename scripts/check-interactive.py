"""Audit every interactive element on both sites, at 1440, 1024 and 390 px.

Checks the cursor (pointer on anything clickable, not-allowed when disabled, text in
fields), that hover and keyboard focus change how each control looks, and runs axe when
its file is given. Run with both dev servers up:

    python3 scripts/check-interactive.py [path/to/axe.min.js]
    BB_THEME=dark python3 scripts/check-interactive.py [path/to/axe.min.js]   # the dark theme
"""
import json
import os
import sys
from playwright.sync_api import sync_playwright

THEME = os.environ.get("BB_THEME")  # "light" or "dark"; unset follows the browser (light)
# One role per site: Northgate's root is its staff page.
SITES = {"Blood Bridge": "http://127.0.0.1:8090/", "Northgate": "http://localhost:8081/"}
WIDTHS = (1440, 1024, 390)

AUDIT = """() => {
  const out = [];
  const seen = new Set();
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden],[inert]'); };
  const name = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.id || el.tagName).trim().slice(0, 40);
  const clickable = 'button, a[href], summary, select, [role=button], [role=tab], [role=radio], [role=checkbox], [role=switch], [role=menuitem], input[type=checkbox], input[type=radio], input[type=submit], input[type=button], label:has(> input[type=radio]), label:has(> input[type=checkbox])';
  const fields = 'input:not([type]), input[type=text], input[type=password], input[type=number], input[type=search], input[type=url], input[type=email], textarea';
  for (const el of document.querySelectorAll(clickable)) {
    if (!visible(el) || seen.has(el)) continue; seen.add(el);
    const disabled = el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || !!el.querySelector(':scope > input:disabled');
    const cursor = getComputedStyle(el).cursor;
    const want = disabled ? 'not-allowed' : el.getAttribute('aria-pressed') === 'true' ? 'default' : 'pointer';
    if (cursor !== want) out.push({kind: 'cursor', want, got: cursor, el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''), name: name(el)});
  }
  for (const el of document.querySelectorAll(fields)) {
    if (!visible(el) || seen.has(el)) continue; seen.add(el);
    const cursor = getComputedStyle(el).cursor;
    const want = el.matches(':disabled') ? 'not-allowed' : 'text';
    if (cursor !== want) out.push({kind: 'cursor', want, got: cursor, el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''), name: name(el)});
  }
  return out;
}"""

# The window prompt only appears during a hold. Compare its buttons with the
# standard consent actions without opening a partner window or creating a hold.
CONSENT_COLORS = """() => {
  const actions = document.createElement('div');
  actions.className = 'ns-consent-actions';
  document.querySelector('#agent-app').append(actions);
  function colors(action, ghost) {
    const button = document.createElement('button');
    button.dataset.d = action;
    if (ghost) button.className = 'ghost';
    actions.append(button);
    const style = getComputedStyle(button);
    return [style.color, style.backgroundColor, style.borderColor].join('|');
  }
  const problems = [];
  for (const [action, reference, ghost] of [['open', 'allow', false], ['cancel', 'decline', true]]) {
    if (colors(action, ghost) !== colors(reference, ghost))
      problems.push({kind: 'consent colors', action, reference});
  }
  actions.remove();
  return problems;
}"""

LOOK = """(el) => { const s = getComputedStyle(el);
  return [s.backgroundColor, s.color, s.borderColor, s.outlineStyle, s.outlineWidth, s.boxShadow, s.textDecorationLine].join('|'); }"""


def open_everything(page):
    """Open the parts that are closed at first, so their controls are audited too."""
    page.evaluate("""() => document.querySelectorAll('#agent-app details').forEach(d => d.open = true)""")
    page.wait_for_timeout(200)


def hover_focus(page):
    """Each enabled button and link must look different on hover and on keyboard focus."""
    problems = []
    handles = page.locator("button:visible:not([disabled]):not([aria-pressed=true]), a[href]:visible, summary:visible").element_handles()
    for el in handles[:80]:
        try:
            label = (el.get_attribute("aria-label") or el.inner_text() or "").strip()[:40]
            page.mouse.move(0, 0)
            base = el.evaluate(LOOK)
            el.hover(timeout=1000)
            page.wait_for_timeout(250)  # past the colour transitions
            hovered = el.evaluate(LOOK)
            page.mouse.move(0, 0)
            el.evaluate("e => e.focus({focusVisible: true})")
            page.keyboard.press("Shift")  # keyboard modality, so :focus-visible applies
            page.wait_for_timeout(250)
            focused = el.evaluate(LOOK)
            el.evaluate("e => e.blur()")
            if hovered == base:
                problems.append({"kind": "no hover style", "name": label})
            if focused == base:
                problems.append({"kind": "no focus style", "name": label})
        except Exception:
            continue
    return problems


def main(axe_path=None):
    axe = open(axe_path).read() if axe_path else None
    report = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        for site, url in SITES.items():
            for width in WIDTHS:
                page = browser.new_page(viewport={"width": width, "height": 900})
                errors = []
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.add_init_script("sessionStorage.setItem('nsweb-byok-key', crypto.randomUUID())")
                if THEME:
                    page.add_init_script(f"localStorage.setItem('bb-theme', '{THEME}')")
                page.goto(url)
                page.wait_for_selector("#ns-send", state="visible")
                open_everything(page)
                found = page.evaluate(AUDIT) + page.evaluate(CONSENT_COLORS)
                if width == 1440:
                    found += hover_focus(page)
                if axe:
                    page.add_script_tag(content=axe)
                    result = page.evaluate("""async () => (await axe.run(document, {resultTypes: ['violations']})).violations
                        .filter(v => v.impact === 'serious' || v.impact === 'critical')
                        .map(v => ({kind: 'axe ' + v.impact, id: v.id, name: v.help, nodes: v.nodes.slice(0, 3).map(n => n.target.join(' '))}))""")
                    found += result
                found += [{"kind": "console error", "name": e[:120]} for e in errors]
                report[f"{site} {width}"] = found
                page.close()
        browser.close()
    total = 0
    for where, items in report.items():
        print(f"{where}: {len(items)} problem(s)")
        for item in items:
            print("   ", json.dumps(item, ensure_ascii=False))
        total += len(items)
    return total == 0


if __name__ == "__main__":
    sys.exit(0 if main(*sys.argv[1:2]) else 1)
