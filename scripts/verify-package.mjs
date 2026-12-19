import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { validatePackage, validateRuns, scenarios } from './package-checks.mjs';

const root = resolve(import.meta.dirname, '..');
const { values } = parseArgs({ options: { out: { type: 'string' }, loopback: { type: 'boolean' } } });
const read = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const manifest = read('package.json');
assert.equal(manifest.private, true);
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
const fixture = read('tests/fixtures/contract-v1.json');
assert.equal(fixture.version, 1);
assert.equal(fixture.cases.length, 53);
const required = [
  ...scenarios.map((name) => 'scenario ' + name),
  'the official SDK maps the package to private app components with no external transport',
];
for (const sample of fixture.cases) {
  required.push('contract ' + sample.id);
  for (const event of sample.callbacks ?? [])
    required.push('callback ' + event.headers['x-avatcado-delivery-id']);
}
assert.equal(new Set(required).size, 66);
const dist = resolve(root, 'dist');
const names = validatePackage(dist);
const name = 'avatcado-make-' + manifest.version + '.zip';
const temp = mkdtempSync(resolve(tmpdir(), 'avatcado-make-'));
const archive = resolve(temp, name);
const installed = resolve(temp, 'installed');
try {
  execFileSync('python3', [resolve(root, 'scripts/archive.py'), dist, archive, installed], {
    cwd: temp,
    input: JSON.stringify(names),
    timeout: 30000,
  });
  validatePackage(installed);
  const tests = readdirSync(resolve(root, 'tests'))
    .filter((name) => name.endsWith('.test.mjs'))
    .map((name) => resolve(root, 'tests', name));
  const report = execFileSync(process.execPath, ['--test', '--test-reporter=tap', ...tests], {
    cwd: root,
    env: { ...process.env, AVATCADO_TEST_APP: installed },
    encoding: 'utf8',
    timeout: 60000,
  });
  validateRuns(report, required);
  if (values.loopback) {
    const { verifyLoopback } = await import('./verify-loopback.mjs');
    await verifyLoopback(installed, fixture);
  }
  if (values.out !== undefined) {
    const destination = resolve(values.out);
    mkdirSync(destination);
    copyFileSync(archive, resolve(destination, name));
  }
  console.log(
    'Verified ' +
      names.length +
      ' files in a clean extraction, including the SDK rehearsal, 53 requests, five callbacks and seven scenarios.',
  );
  console.log(createHash('sha256').update(readFileSync(archive)).digest('hex') + '  ' + name);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
