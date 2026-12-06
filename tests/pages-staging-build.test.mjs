import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/build-pages.mjs', import.meta.url));

test('staging identifies develop on every page and routes desktop installs to the stable site', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'goblinworks-staging-build-'));
  t.after(() => rm(temp, {recursive:true, force:true}));
  const commit = 'a'.repeat(40);
  const preview = join(temp, 'staging');
  const production = join(temp, 'stable');
  await Promise.all([
    run(process.execPath, [script, preview, '--staging', commit]),
    run(process.execPath, [script, production])
  ]);
  assert.deepEqual(JSON.parse(await readFile(join(preview, 'build.json'), 'utf8')), {
    environment:'staging', repository:'cnkpro/goblinworks', branch:'develop', commit
  });
  await assert.rejects(readFile(join(production, 'build.json')), {code:'ENOENT'});
  for (const page of ['index.html','app/index.html','app/factory.html','app/guide.html','app/tutorial.html']) {
    const html = await readFile(join(preview, page), 'utf8');
    assert.match(html, /<html [^>]*data-environment="staging"/);
    assert.match(html, /Staging · /);
    assert.ok(html.includes('https://github.com/cnkpro/goblinworks/commit/' + commit));
    assert.ok(html.includes('href="https://cnkpro.github.io/goblinworks/"'));
    assert.doesNotMatch(html, /href="(?:\.\.\/)?#downloads"|\/releases\/download\//);
    const stable = await readFile(join(production, page), 'utf8');
    assert.doesNotMatch(stable, /stage-build|data-environment="staging"|staging\.css/);
  }
  await assert.rejects(run(process.execPath, [script, join(temp, 'invalid'), '--staging', 'develop']), /full commit SHA/);
});
