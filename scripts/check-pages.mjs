// Validate the exact Pages artifact, including references under the project prefix.
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {digest, HOUSES, REGIONS} from '../desktop/markets/feeds.mjs';

const root = resolve(process.argv[2]);
const site = new URL('https://cnkpro.github.io/goblinworks/');
for (const page of ['index.html', 'app/index.html', 'app/factory.html', 'app/tutorial.html']) {
  const html = await readFile(join(root, page), 'utf8');
  if (page === 'index.html') {
    assert.match(html, /href="(?:\.\/)?app\/(?:index\.html)?"/, 'The home page must offer the browser app');
    assert.match(html, /href="#downloads"/, 'The home page must offer desktop downloads');
  }
  for (const [, reference] of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"'<>]+)["']/gi)) {
    const url = new URL(reference, new URL(page, site));
    if (url.origin !== site.origin) continue;
    assert.ok(url.pathname.startsWith(site.pathname), 'URL escapes the project site: ' + reference + ' in ' + page);
    const local = url.pathname.slice(site.pathname.length) + (url.pathname.endsWith('/') ? 'index.html' : '');
    assert.ok((await stat(join(root, local))).isFile(), 'Missing file: ' + local);
  }
}

const marketDir = join(root, 'app/data/markets');
const status = JSON.parse(await readFile(join(marketDir, 'status.json'), 'utf8'));
const expected = new Set(Object.keys(REGIONS).flatMap(region => HOUSES.map(id => region + '/' + id)));
assert.equal(status.markets.length, expected.size);
let available = 0;
for (const state of status.markets) {
  const key = state.region + '/' + state.house_id;
  assert.ok(expected.delete(key), 'Unexpected or duplicate house: ' + key);
  if (!state.revision) {
    assert.ok(state.pending && !state.snapshot_utc, 'Missing price book without a waiting state: ' + key);
    continue;
  }
  assert.match(state.revision, /^[a-f0-9]{64}$/);
  const bytes = await readFile(join(marketDir, key + '-' + state.revision + '.json'));
  assert.equal(digest(bytes), state.revision);
  const book = JSON.parse(bytes);
  assert.equal(book.region, state.region);
  assert.equal(book.house_id, state.house_id);
  assert.equal(book.snapshot_utc, state.snapshot_utc);
  assert.equal(book.limited_depth, state.limited_depth);
  available++;
}
assert.ok(available > 0, 'No public price data in the Pages artifact');
console.log('Verified project-relative links and ' + available + ' published market books.');
