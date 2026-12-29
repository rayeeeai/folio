import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const path = new URL('sw.js', root);
const old = readFileSync(path, 'utf8');
const files = JSON.parse(old.match(/^const FILES = (.*);/m)[1]).filter(x => !x.startsWith('js/') || !x.endsWith('.js'));
const modules = readdirSync(new URL('js/', root), { recursive: true })
  .filter(name => name.endsWith('.js'))
  .map(name => 'js/' + name.replaceAll('\\', '/')).sort();
files.push(...modules);
if (!files.includes('css/study.css')) files.push('css/study.css');
const manifest = old.replace(/^const FILES = .*;/m, 'const FILES = '+JSON.stringify(files)+';')
  .replace(/^const VERSION = .*;/m, 'const VERSION = null;')
  .replace('tools/build-sw.mjs','scripts/update-cache.mjs');
const hash = createHash('sha256').update(manifest);
for (const file of files.slice(1)) hash.update(readFileSync(new URL(file, root)));
const updated = manifest.replace('const VERSION = null;', "const VERSION = '"+hash.digest('hex').slice(0,12)+"';");
if (old !== updated) writeFileSync(path, updated);
