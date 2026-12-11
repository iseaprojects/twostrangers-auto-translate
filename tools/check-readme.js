/*
 * Sanity-checks both READMEs: every local image or file exists and every
 * in-page link points at a real heading.
 *
 *   node tools/check-readme.js
 */
const fs = require('fs');

const FILES = ['README.md', 'README.es.md'];

function slug(heading) {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

let failed = false;

for (const file of FILES) {
  const source = fs.readFileSync(file, 'utf8');

  const refs = new Set();
  for (const match of source.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) refs.add(match[1]);
  for (const match of source.matchAll(/<img[^>]+src="([^"]+)"/g)) refs.add(match[1]);
  for (const match of source.matchAll(/\]\(([^)]+)\)/g)) {
    const url = match[1];
    if (!url.startsWith('http') && !url.startsWith('#') && !url.startsWith('mailto')) {
      refs.add(url);
    }
  }

  const missing = [...refs].filter((ref) => {
    if (ref.startsWith('http') || ref.startsWith('#')) return false;
    const path = decodeURIComponent(ref);
    return !fs.existsSync(path) || fs.statSync(path).size === 0;
  });

  const headings = [...source.matchAll(/^## (.+)$/gm)].map((match) => slug(match[1]));
  const anchors = [
    ...[...source.matchAll(/\]\(#([^)]+)\)/g)].map((match) => match[1]),
    ...[...source.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]),
  ];
  const broken = anchors.filter((anchor) => !headings.includes(anchor));

  if (missing.length || broken.length) {
    failed = true;
    if (missing.length) console.error(`FAIL  ${file}: missing ${missing.join(', ')}`);
    if (broken.length) console.error(`FAIL  ${file}: broken anchors ${broken.join(', ')}`);
  } else {
    console.log(
      `PASS  ${file}: ${refs.size} local assets, ${headings.length} sections, ${anchors.length} in-page links`
    );
  }
}

process.exit(failed ? 1 : 0);
