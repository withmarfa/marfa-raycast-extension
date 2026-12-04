#!/usr/bin/env node
// `npm ls` checks only package.json's range, so a bump inside it passes with a stale node_modules.
// The lockfile is the one place the resolved version is exact.
const fs = require('fs');
const path = require('path');

const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
let failed = false;
for (const [key, { version }] of Object.entries(lock.packages ?? {})) {
  if (!key.startsWith('node_modules/@withmarfa/') || !version) continue;
  let installed;
  try {
    installed = JSON.parse(fs.readFileSync(path.join(key, 'package.json'), 'utf8')).version;
  } catch {
    installed = null;
  }
  if (installed !== version) {
    console.error(
      `${key.slice('node_modules/'.length)}: installed ${installed ?? '(missing)'}, lockfile resolves ${version}. Reinstall: npm ci`,
    );
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
