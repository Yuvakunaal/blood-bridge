"""Blood group O must be drawn as a round letter, never as narrow as the number 0."""


def round_o(page, state=""):
    """Measure the drawn O of every visible group label, in whatever font is used."""
    found, narrow = page.evaluate("""async () => {
        await document.fonts.ready;
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const narrow = [];
        let found = 0;
        for (let node; (node = walk.nextNode()); )
            for (const label of node.data.matchAll(/(?<![A-Za-z0-9])O(?=[+\\u2212-](?![A-Za-z0-9]))/g)) {
                const range = document.createRange();
                range.setStart(node, label.index);
                range.setEnd(node, label.index + 1);
                const { width } = range.getBoundingClientRect();
                if (!width) continue;
                found++;
                // Both fonts draw 0 about 0.6 em wide. Geist's round O is about 0.75 em.
                const ratio = width / parseFloat(getComputedStyle(node.parentElement).fontSize);
                if (ratio < 0.68) narrow.push([node.data.trim().slice(0, 40), ratio]);
            }
        return [found, narrow];
    }""")
    assert not narrow, (state, "group O looks like 0", narrow[:5])
    return found
