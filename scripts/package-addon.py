#!/usr/bin/env python3
"""Build a game-ready addon archive with the correct Interface/AddOns folder layout."""
from pathlib import Path
import json
import zipfile

root = Path(__file__).resolve().parents[1]
folder = root / "addon" / "Goblinworks"
release = root / "release"
release.mkdir(exist_ok=True)
version = json.loads((root / "package.json").read_text())["version"]
toc = (folder / "Goblinworks.toc").read_text(encoding="utf-8-sig")
if f"## Version: {version}" not in toc.splitlines():
    raise ValueError("The addon and desktop release versions differ.")
if (folder / "LICENSE.txt").read_bytes() != (root / "LICENSE").read_bytes():
    raise ValueError("The addon must include the same MIT notice as the desktop app.")
entries = [line.strip() for line in toc.splitlines() if line.strip() and not line.startswith("#")]
archive = release / f"Goblinworks-{version}-WoW-Addon.zip"
with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as out:
    for name in ["Goblinworks.toc", *entries, "LICENSE.txt"]:
        if Path(name).name != name:
            raise ValueError(f"Unexpected addon file: {name}")
        out.write(folder / name, "Goblinworks/" + name)
print(archive.name)
