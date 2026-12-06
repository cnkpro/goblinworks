"""Verify the bundled downloads. A staged site can fall back to the last public release."""
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.archives = set()

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href", "")
        if tag == "a" and href.endswith(".zip"):
            self.archives.add(href)


repo = "cnkpro/goblinworks"
platforms = ("macOS-arm64", "macOS-x64", "Windows-x64")


def bundle_links(tag):
    match = re.fullmatch(r"(?:official-)?v(\d+\.\d+\.\d+(?:-[\w.-]+)?)", tag)
    if not match:
        raise ValueError(f"Unrecognized Goblinworks release tag {tag!r}")
    version = match.group(1)
    return {f"https://github.com/{repo}/releases/download/{tag}/Goblinworks-{version}-{platform}.zip"
            for platform in platforms}


def release_at(path):
    headers = {"User-Agent": "Goblinworks-page-verification"}
    if token := os.environ.get("GH_TOKEN"):
        headers["Authorization"] = "Bearer " + token
    with urlopen(Request(f"https://api.github.com/repos/{repo}/releases/{path}", headers=headers),
                 timeout=30) as response:
        return json.load(response)


def verified(release):
    archives = {a["browser_download_url"] for a in release["assets"]
                if a["name"].endswith(".zip") and a["state"] == "uploaded" and a["size"] > 0}
    return not release["draft"] and archives == bundle_links(release["tag_name"])


root = Path(__file__).resolve().parents[1]
staged = len(sys.argv) == 2
page = Path(sys.argv[1]) if staged else root / "download" / "index.html"
html = page.read_text(encoding="utf-8")
links = Links()
links.feed(html)
tags = {url.split("/releases/download/")[-1].split("/")[0] for url in links.archives}
if len(tags) != 1 or links.archives != bundle_links(tag := tags.pop()):
    raise SystemExit("The home page must link to the three platform bundles of one release.")

try:
    release = release_at("tags/" + tag)
except HTTPError as error:
    if error.code != 404:
        raise
    release = None
if release is None or not verified(release):
    if not staged:
        raise SystemExit(f"The three bundles for {tag} have not been published yet.")
    # Main can advance to an upcoming desktop release while hourly market publishing continues.
    latest = release_at("latest")
    if not verified(latest):
        raise SystemExit("The latest release does not have all three desktop app + addon bundles.")
    new_tag = latest["tag_name"]
    html = html.replace(f"/releases/tag/{tag}\">", f"/releases/tag/{new_tag}\">")
    html = html.replace(f"/blob/{tag}/", f"/blob/{new_tag}/")
    for old, new in zip(sorted(bundle_links(tag)), sorted(bundle_links(new_tag))):
        html = html.replace(old, new)
    html = re.sub(r'(<a class="version"[^>]+>)[^<]*(</a>)', r'\g<1>' + new_tag + r'\g<2>', html)
    page.write_text(html, encoding="utf-8")
    tag = new_tag
print(f"Verified the three published bundles for {tag}.")
