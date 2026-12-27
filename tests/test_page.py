"""The hosted page must stay readable to search engines and link previews without scripts."""

import json
import re
from pathlib import Path

PAGE = Path("index.html").read_text(encoding="utf8")
HOME = "https://pulsixenergy.ai/grid/map"


def meta(name):
    tag = next(t for t in re.findall(r"<meta[^>]+>", PAGE) if f'"{name}"' in t)
    return re.search(r'content="([^"]+)"', tag).group(1)


def test_page_describes_itself():
    title = re.search(r"<title>(.+)</title>", PAGE).group(1)
    assert "Pulsix Grid" in title and len(title) <= 60
    assert 50 <= len(meta("description")) <= 165
    assert f'<link rel="canonical" href="{HOME}" />' in PAGE
    assert meta("og:url") == HOME
    assert meta("og:image").startswith("https://pulsixenergy.ai/assets/grid-card-")
    assert (meta("og:image:width"), meta("og:image:height")) == ("1200", "630")


def test_structured_data_names_the_project():
    data = json.loads(re.search(r'ld\+json">(.*?)</script>', PAGE, re.DOTALL).group(1))
    assert data["name"] == "Pulsix Grid" and data["url"] == HOME
    assert data["sameAs"] == ["https://github.com/Zebrix-Group/pulsix-grid"]


def test_text_is_readable_without_scripts():
    assert "color: #d5e6dd" in PAGE and "background: #050807" in PAGE  # Light text on dark.
    root = PAGE[PAGE.index('id="root"') : PAGE.index('src="/web/app.tsx"')]
    assert root.count("<h1>") == 1
    for words in (
        "OpenStreetMap contributors",
        "Not affiliated with",
        "?region=national",
        "/pulsix-grid",
    ):
        assert words in root
