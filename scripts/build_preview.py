#!/usr/bin/env python3
"""Build the file:// friendly single-file preview from the current app and data."""

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    game = (ROOT / "game.js").read_text(encoding="utf-8")
    data = []
    for filename in (
        "events.json",
        "pre-modern-events.json",
        "curriculum-supplements.json",
    ):
        data.extend(json.loads((ROOT / "data" / filename).read_text(encoding="utf-8")))

    html = html.replace('<link rel="stylesheet" href="styles.css">', f"<style>\n{css}\n</style>")
    html = html.replace('  <script src="supabase-config.js"></script>\n', "")
    html = html.replace('  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>\n', "")
    html = html.replace('  <script src="game.js" defer></script>\n', "")

    inline_data = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    inline_data = inline_data.replace("<", "\\u003c")
    hints = json.loads((ROOT / "data" / "event-hints.json").read_text(encoding="utf-8"))
    inline_hints = json.dumps(hints, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    injected = (
        "<script>window.HASAME_PREVIEW=true;"
        f"window.HASAME_INLINE_EVENTS={inline_data};window.HASAME_INLINE_HINTS={inline_hints};</script>\n"
        f"<script>\n{game}\n</script>\n"
    )
    html = html.replace("</body>", f"{injected}</body>")
    (ROOT / "preview-standalone.html").write_text(html, encoding="utf-8")
    print(f"preview-standalone.html: {len(data):,} cards")


if __name__ == "__main__":
    main()
