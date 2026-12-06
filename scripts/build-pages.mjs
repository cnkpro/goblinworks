// Assemble the public project site from the same interface and catalog shipped on desktop.
import {cp, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildWebFactory} from './build-web-factory.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const [output, markets] = process.argv.slice(2);
if (!output) throw new Error('Usage: node scripts/build-pages.mjs <empty-site-directory> [<markets-directory>]');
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
for (const name of ['index.html','factory.html','guide.html','tutorial.html']) {
  const file = join(app, name);
  const html = (await readFile(file, 'utf8'))
    .replace('<html lang="en">', '<html lang="en" data-platform="web">')
    .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">')
    .replace('<script type="module" src="software.js"></script>', '');
  await writeFile(file, html);
}
