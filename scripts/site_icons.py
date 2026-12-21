"""Browser assertions shared by the desk and staff walkthroughs."""

import re


def check_icons(page):
    mark = page.locator("header .site-mark")
    mark.wait_for()
    svg = page.locator('link[rel="icon"][type="image/svg+xml"]')
    path = svg.get_attribute("href")
    assert re.fullmatch(r"/[a-f0-9]{12}-favicon\.svg", path), path
    prefix = path.removesuffix("favicon.svg")
    for name in ("favicon.png", "apple-touch-icon.png"):
        assert page.locator(f'link[href="{prefix}{name}"]').count() == 1
    assert mark.evaluate(
        """async (el, path) => {
        const image = new Image();
        image.src = path;
        await image.decode();
        const {maskImage, width, height} = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const title = el.nextElementSibling.getBoundingClientRect();
        return maskImage.includes(image.src) && width === height && rect.width >= 24
            && title.left > rect.right && Math.abs(title.top + title.height / 2 - rect.top - rect.height / 2) <= 1;
    }""",
        path,
    )
