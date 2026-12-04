#!/usr/bin/env python3
"""Build the file:// friendly single-file preview from the current app and data."""

import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    game = (ROOT / "game.js").read_text(encoding="utf-8")
    html = html.replace('<link rel="stylesheet" href="styles.css">', f"<style>\n{css}\n</style>")
    html = html.replace('  <script src="supabase-config.js" defer></script>\n', "")
    html = html.replace('  <script src="game.js" defer></script>\n', "")

    manifest = json.loads((ROOT / "data" / "deck-manifest.json").read_text(encoding="utf-8"))

    def embed(identifier: str, value: str) -> str:
        safe = value.strip().replace("<", "\\u003c")
        return f'<script type="application/json" id="{identifier}">{safe}</script>\n'

    data_dir = ROOT / "data"
    shards = [embed("deck-manifest", (data_dir / "deck-manifest.json").read_text(encoding="utf-8"))]
    for key, meta in manifest["decks"].items():
        if "children" not in meta:
            shards.append(embed(f"deck-{key}", (data_dir / "decks" / f"{key}.json").read_text(encoding="utf-8")))
    injected = "".join(shards) + f"<script>window.HASAME_PREVIEW=true;\n{game}\n</script>\n"
    html = html.replace("</body>", f"{injected}</body>")
    (ROOT / "preview-standalone.html").write_text(html, encoding="utf-8")
    print(f"preview-standalone.html: {manifest['total']:,} cards")


if __name__ == "__main__":
    main()
