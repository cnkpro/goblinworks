# Catalog audit and patch runbook

## 1. Establish the baseline

Work inside the game-data worktree. Record the tracking issue, branch, `git rev-parse HEAD`, the catalog’s build, and the release tag you are comparing. Alpha 1.5 desktop shipped as `v1.3.0-alpha.4`. Check the status of the worktree before generating files. The initial Beta 1 audit can be completed without changing either shipped asset.

Use Python 3 for the two standard-library builders. Use Node 22.12 or later for validation. CI uses Node 24. From the repository root, inspect the committed files and run the focused baseline checks:

```sh
git status --short --branch
python3 - <<'PY'
import json
import os
from pathlib import Path
p = Path(os.environ.get("GW_ASSETS", "public/assets"))
c = json.loads((p / "catalog.json").read_text())
m = json.loads((p / "recipe-items.json").read_text())
ids = {r["spell_id"] for r in c["recipes"]}
print("Client:", c["build"], "Cooking:", c["sources"]["cooking_build"])
print("Recipes, items, actions, vendors, scrolls:",
      len(c["recipes"]), len(c["items"]), len(c["actions"]), len(c["vendors"]), len(m))
assert len({r["id"] for r in c["recipes"]}) == len(c["recipes"])
for r in [*c["recipes"], *c["actions"]]:
    assert r["output_id"] is None or str(r["output_id"]) in c["items"], r["id"]
    assert all(str(mat["item"]) in c["items"] and mat["count"] > 0
               for mat in r["materials"]), r["id"]
assert all(key.isdecimal() and spell in ids for key, spell in m.items())
PY
node --test tests/factory-catalog.test.mjs tests/factory-eligibility.test.mjs
```

Record results in the issue even if a provider is offline. The committed artifact can still be audited. The first pass should sample a known Cooking recipe, the Ghost Dye chain, Mooncloth’s station and cooldown, the Salt Shaker action and an unambiguous teaching scroll. Link the IDs and expected results so QA can repeat the checks. [Examples](../../docs/FACTORY_CATALOG.md) · [Salt Shaker and shared cooldowns](../../docs/OPERATIONS_REPORT.md)

## 2. Verify a suspected patch

In the issue, identify the Forever patch or hotfix, its date, the current and proposed build, and affected IDs. Cite the announcement and the field-specific sources from the [source register](SOURCES.md). For player reports, request the build, steps, and a cropped or redacted observation. Keep account names, character GUIDs, and full SavedVariables files private.

When sources disagree, record each value and build. Check the original ID, the game flavor, units, and any server-side hotfix before proposing a change. Leave unresolved fields unknown and flag the conflict in the issue. A feed omission alone is insufficient to retire a stable recipe identity. Escalate builder or schema defects to the developer. Get the product owner’s Beta 1 scope decision for a proposed change outside the agreed maintenance work.

## 3. Generate candidates outside the shipped asset directory

Both builders need network access on a cold run. Start with a new cache for each investigation. The profession and Cooking feeds can change without a new client build, and existing cached files are reused. Keep the inputs, retrieval time and hashes for the duration of review. For a confirmed client change, supply its verified build in `GW_BUILD` before running these commands:

```sh
GW_STAGE=$(mktemp -d)
GW_BUILD=${GW_BUILD:-$(python3 -c 'import json; print(json.load(open("public/assets/catalog.json"))["build"])')}
python3 scripts/build-catalog.py --build "$GW_BUILD" --cache-dir "$GW_STAGE/cache" --output "$GW_STAGE/catalog.json"
python3 scripts/build-recipe-items.py --catalog "$GW_STAGE/catalog.json" --cache-dir "$GW_STAGE/cache" --output "$GW_STAGE/recipe-items.json"
(cd "$GW_STAGE" && shasum -a 256 cache/"$GW_BUILD"/* catalog.json recipe-items.json > SHA256SUMS)
```

A fresh fetch of an unversioned feed may differ from the shipped file. Re-run the Python check from step 1 with `GW_ASSETS="$GW_STAGE" python3 -` to validate the candidate files. Compare recipes by `Profession:spellID`, items and scrolls by numeric ID, and actions by action ID. Summarize additions, removals and changed fields, including unchanged-count substitutions. Review affected material counts, output IDs, minimum yields, binding, vendor units, shared cooldowns and teaching targets. Check every non-null output and reagent against the item map and every scroll target against a recipe spell. Compare names only as a display check. The Salt Shaker guard deliberately stops generation when its pinned relationships disagree. Capture the failure and its inputs for the developer.

## 4. Validate and hand off

Only on an agreed correction branch, copy the reviewed candidates to the matching tracked files so tests exercise them. Target `develop` for the data PR. The launch catalog on `main` changes only through an owner-approved production promotion. If a build pin or generator needs a code change, coordinate it with the developer in the linked issue.

```sh
cp "$GW_STAGE/catalog.json" public/assets/catalog.json
cp "$GW_STAGE/recipe-items.json" public/assets/recipe-items.json
node --test tests/factory-catalog.test.mjs tests/factory-eligibility.test.mjs tests/factory-chain.test.mjs tests/factory-cooldown-observations.test.mjs tests/addon-bridge.test.mjs
npm test
git diff --stat
git diff --check
```

If a verified game change invalidates a golden example, show the old expectation, the new evidence and the affected test in the PR; request QA’s independent check. Report inaccessible sources, missing live character observations and unrun checks explicitly.

Link the PR to the issue. Include the base and candidate builds, source links and row IDs, fetch time, relevant hashes, a readable before/after table, tests run and impacts on saved recipes, the web planner and addon tooltips. Request QA verification and developer review. A data PR does not authorize a release. The developer handles integration and publication after the product owner’s release decision. [QA test policy](../qa/TEST_POLICY.md) · [Developer handoff](../developer/HANDOFF.md)
