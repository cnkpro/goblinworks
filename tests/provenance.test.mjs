import test from 'node:test';
import assert from 'node:assert/strict';
import {basisLabel, freshness, snapshotLabel, utc} from '../public/provenance.js';
import {figures, renderDetail} from '../public/detail.js';

const time = '2026-03-01T10:00:00+01:00';
const now = Date.parse('2026-03-01T09:30:00Z');

test('snapshot age is independent of the last refresh attempt and the client timezone', () => {
  assert.match(utc(time), /09:00 UTC$/);
  assert.equal(freshness(time, now), 'Recent snapshot');
  const boundary = Date.parse(time) + 2 * 60 * 60 * 1000;
  assert.equal(freshness(time, boundary), 'Recent snapshot');
  assert.equal(freshness(time, boundary + 1), 'Stale snapshot');
  assert.equal(freshness(time, Date.parse(time) - 1), 'Future snapshot time');
  for (const missing of [null, '', 'bad']) {
    assert.equal(snapshotLabel(missing, {pending:true, now}), 'Snapshot time unavailable');
  }
});

test('retained, limited-depth and imported prices retain their own origin', () => {
  const previous = snapshotLabel(time, {pending:true, now});
  assert.match(previous, /Recent snapshot.*09:00 UTC.*Previous matched book/);
  const partial = snapshotLabel(time, {pending:true, limited:true, now});
  assert.match(partial, /Limited auction depth/);
  assert.doesNotMatch(partial, /matched/);
  const imported = snapshotLabel(time, {pending:true, imported:true, now});
  assert.match(imported, /09:00 UTC.*Imported report/);
  assert.doesNotMatch(imported, /matched/);
  assert.equal(basisLabel('ask'), 'Current ask');
  assert.equal(basisLabel('recent'), 'Inferred sales (24h)');
});

test('switching a legacy cooking report to current ask rounds integer fees and rejects overflowing totals', () => {
  const row = {sell_at:'recent', lowest_output_ask_copper:39, units_made:3, crafting_total_copper:120, ah_cut_pct:15};
  assert.deepEqual(figures(row,'ask'), {unit:39, gross:117, fee:17, profit:-20});
  const large = {...row, units_made:1, lowest_output_ask_copper:Number.MAX_SAFE_INTEGER};
  const expectedFee = Number(BigInt(large.lowest_output_ask_copper) * 15n / 100n);
  assert.equal(figures(large,'ask').fee, expectedFee);
  assert.deepEqual(figures({...large, units_made:2}, 'ask'), {unit:Number.MAX_SAFE_INTEGER, gross:null, fee:null, profit:null});
});

test('recipe details identify the market, snapshot source, cost evidence and sales assumption', t => {
  const previousDocument = globalThis.document;
  t.after(() => { if (previousDocument) globalThis.document=previousDocument; else delete globalThis.document; });
  globalThis.document = {activeElement:{}};
  const button = {addEventListener() {}};
  const container = {dataset:{},contains:()=>false,querySelector:selector=>selector === '.rd-bookmark' ? button : null};
  const row = {key:'EU|110|100',recipe:'Cooked Fish',region:'EU',ruleset:'PvP',house:'Alliance',
    snapshot_utc:time,profession:'Cooking',price_basis:'recent',crafts:1,units_made:1,ingredients_copper:30};
  renderDetail(container, row, {pending:true});
  assert.match(container.innerHTML, /Cooking · EU · PvP · Alliance/);
  assert.match(container.innerHTML, /09:00 UTC · Previous matched book · Inferred sales \(24h\)/);
  assert.match(container.innerHTML, /Verified ingredient listing prices/);
  assert.match(container.innerHTML, /Estimated gross sale/);
  renderDetail(container, row, {imported:true, basis:'ask'});
  assert.match(container.innerHTML, /Imported report · Current ask/);
  assert.match(container.innerHTML, /Ingredient costs from the report/);
  renderDetail(container, {...row, ingredients_copper:null}, {limitedDepth:true});
  assert.match(container.innerHTML, /Ingredient prices incomplete/);
  assert.match(container.innerHTML, /Limited auction depth/);
});
