"""Publish the share page only when all three of its bundles exist on GitHub."""
from html.parser import HTMLParser
import json
from pathlib import Path
from urllib.request import Request, urlopen

class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.archives = set()

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href", "")
        if tag == "a" and href.endswith(".zip"):
            self.archives.add(href)

root = Path(__file__).resolve().parents[1]
package = json.loads((root / "package.json").read_text())
version = package["version"]
tag = ("official-v" if package.get("goblinworksReleaseTrain") == "official" else "v") + version
repo = "cnkpro/goblinworks"
base = f"https://github.com/{repo}/releases/download/{tag}/"
expected = {base + f"Goblinworks-{version}-{platform}.zip"
            for platform in ["macOS-arm64", "macOS-x64", "Windows-x64"]}
links = Links()
links.feed((root / "download" / "index.html").read_text(encoding="utf-8"))
if links.archives != expected:
    raise SystemExit("The download page must link directly to the three platform bundles for " + tag)
api = f"https://api.github.com/repos/{repo}/releases/tags/{tag}"
with urlopen(Request(api, headers={"User-Agent": "Goblinworks-page-verification"}), timeout=30) as response:
    release = json.load(response)
archives = {a["browser_download_url"] for a in release["assets"]
            if a["name"].endswith(".zip") and a["state"] == "uploaded" and a["size"] > 0}
if release["draft"] or archives != expected:
    raise SystemExit("Public release assets must match the bundles linked on the download page.")
print(f"Verified the three published bundles for {tag}.")
