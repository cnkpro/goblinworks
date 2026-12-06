// Assemble the public project site from the same interface and catalog shipped on desktop.
import {cp, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {buildWebFactory} from './build-web-factory.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const {positionals, values} = parseArgs({options:{staging:{type:'string'}}, allowPositionals:true});
const [output, markets] = positionals;
if (!output || positionals.length > 2) throw new Error('Usage: node scripts/build-pages.mjs <empty-site-directory> [<markets-directory>] [--staging <commit-sha>]');
if (values.staging !== undefined && !/^[0-9a-f]{40}$/.test(values.staging)) throw new Error('Staging requires a full commit SHA.');
const site = resolve(output);
await mkdir(site, {recursive:true});
if ((await readdir(site)).length) throw new Error('Choose an empty site directory.');
const app = join(site, 'app');

await cp(join(root, 'download'), site, {recursive:true});
await cp(join(root, 'public'), app, {recursive:true});
await cp(join(root, 'web/guide.html'), join(app, 'guide.html'));
await buildWebFactory(app);
if (markets) await cp(resolve(markets), join(app, 'data/markets'), {recursive:true});
await writeFile(join(site, '.nojekyll'), '');

const policy = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data: https://render.worldofwarcraft.com",
  "connect-src 'self' https://auctionhouse.tk.gg", "font-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');
const appPages = ['index.html','factory.html','guide.html','tutorial.html'];
for (const name of appPages) {
  const file = join(app, name);
  const html = (await readFile(file, 'utf8'))
    .replace('<html lang="en">', '<html lang="en" data-platform="web">')
    .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">')
    .replace('<script type="module" src="software.js"></script>', '');
  await writeFile(file, html);
}

if (values.staging) {
  const repository = 'cnkpro/goblinworks';
  const commit = values.staging;
  const stable = 'https://cnkpro.github.io/goblinworks/';
  const banner = `<aside class="stage-build" aria-label="Build information"><span><strong>Staging</strong> · develop · <a href="https://github.com/${repository}/commit/${commit}" aria-label="View staging commit ${commit}"><code>${commit.slice(0, 7)}</code></a></span><a href="${stable}">Stable site</a></aside>`;
  await cp(join(root, 'web/staging/index.html'), join(site, 'index.html'));
  await cp(join(root, 'web/staging/staging.css'), join(site, 'staging.css'));
  await writeFile(join(site, 'build.json'), JSON.stringify({environment:'staging', repository, branch:'develop', commit}) + '\n');

  for (const page of ['index.html', ...appPages.map(name => 'app/' + name)]) {
    const file = join(site, page);
    const css = page === 'index.html' ? 'staging.css' : '../staging.css';
    const html = (await readFile(file, 'utf8'))
      .replace('<html ', '<html data-environment="staging" ')
      .replace('<title>', '<title>Staging · ')
      .replace('</head>', `<meta name="robots" content="noindex"><link rel="stylesheet" href="${css}"></head>`)
      .replace('<body>', '<body>' + banner)
      .replaceAll('href="../#downloads"', `href="${stable}#downloads"`)
      .replace('>Desktop + addon</a>', '>Stable desktop + addon</a>')
      .replace('>Download desktop + addon</a>', '>Download stable app + addon</a>')
      .replace('>desktop downloads page</a>', '>stable desktop downloads page</a>');
    await writeFile(file, html);
  }
}
