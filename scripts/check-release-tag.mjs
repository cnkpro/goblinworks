import {readFileSync} from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const official = pkg.goblinworksReleaseTrain === 'official';
const tag = (official ? 'official-v' : 'v') + pkg.version;
if ((official && !/^[1-9]\d*\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(pkg.version)) || tag !== process.env.GITHUB_REF_NAME) {
  throw new Error('Release tag must match the packaged version and release train.');
}
