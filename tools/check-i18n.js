/*
 * Checks the locale catalogs against the strings the code actually asks for.
 *
 *   node tools/check-i18n.js
 *
 * Fails when a referenced key is missing from English, or when the Spanish
 * catalog has a different key set. Keys used through maps (provider
 * descriptions, toast pairs, error codes) are listed explicitly.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const read = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const en = read('extension/_locales/en/messages.json');
const es = read('extension/_locales/es/messages.json');

const FILES = [
  'extension/src/content.js',
  'extension/src/background.js',
  'extension/src/options.js',
  'extension/src/popup.js',
  'extension/src/page-hook.js',
  'extension/src/options.html',
  'extension/src/popup.html',
];

const DYNAMIC = ['google', 'googleclients5', 'mymemory', 'mozhi', 'deepl', 'libretranslate', 'lingva', 'llm', 'llmlocal'].map(
  (id) => `provider_${id}_desc`
);

const used = new Set();
for (const file of FILES) {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
  for (const match of source.matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) used.add(match[1]);
  for (const match of source.matchAll(/data-i18n(?:-title|-placeholder)?="([A-Za-z0-9_]+)"/g)) {
    used.add(match[1]);
  }
}

const expected = new Set([...used, ...DYNAMIC]);

const missingEn = [...expected].filter((key) => !en[key]);
const missingEs = [...expected].filter((key) => !es[key]);
const enOnly = Object.keys(en).filter((key) => !es[key]);
const esOnly = Object.keys(es).filter((key) => !en[key]);

console.log(`referenced keys: ${expected.size}`);
console.log(`catalog size: en ${Object.keys(en).length} / es ${Object.keys(es).length}`);

const problems = [];
if (missingEn.length) problems.push(`missing in en: ${missingEn.join(', ')}`);
if (missingEs.length) problems.push(`missing in es: ${missingEs.join(', ')}`);
if (enOnly.length) problems.push(`en-only keys: ${enOnly.join(', ')}`);
if (esOnly.length) problems.push(`es-only keys: ${esOnly.join(', ')}`);

if (problems.length) {
  for (const problem of problems) console.error(`FAIL  ${problem}`);
  process.exit(1);
}

console.log('PASS  both catalogs cover every referenced string');
