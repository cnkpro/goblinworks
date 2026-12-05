import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('desktop release and bundled addon share a version and MIT notice',async()=>{
  const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
  const [metadata,manifest,original,bundled]=await Promise.all([
    read('package.json'),read('addon/Goblinworks/Goblinworks.toc'),read('LICENSE'),read('addon/Goblinworks/LICENSE.txt'),
  ]);
  assert.equal(manifest.split(/\r?\n/).find(line=>line.startsWith('## Version: ')), '## Version: '+JSON.parse(metadata).version);
  assert.equal(JSON.parse(metadata).license,'MIT');
  assert.equal(original,bundled);
});
