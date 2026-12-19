import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { validatePackage, validateRuns } from '../scripts/package-checks.mjs';
import gateway from '../scripts/consumer.cjs';

const root = resolve(process.env.AVATCADO_TEST_APP || 'dist');
test('the distribution contains only the reviewed app definitions, scenarios and receiver', () => {
  const names = validatePackage(root);
  assert.ok(names.includes('icon.png'));
  assert.equal(names.filter((name) => name.startsWith('modules/')).length, 90);
});
test('a package cannot ship a stray secret, a missing section or a symlink', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'make-package-negative-'));
  try {
    cpSync(root, dir, { recursive: true });
    const file = resolve(dir, 'connection/api.iml.json');
    writeFileSync(resolve(dir, 'secret.key'), 'example');
    assert.throws(() => validatePackage(dir));
    rmSync(resolve(dir, 'secret.key'));
    writeFileSync(file, JSON.stringify({ apiKey: 'avat_live_example' }));
    assert.throws(() => validatePackage(dir));
    rmSync(file);
    assert.throws(() => validatePackage(dir));
    symlinkSync(resolve(dir, 'app.json'), file);
    assert.throws(() => validatePackage(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('the offline adapter rejects unknown functions and fields outside its declared context', () => {
  for (const text of [
    '{{run()}}',
    '{{a.b}}',
    '{{parameters.a = 1}}',
    '{{parameters.a + }}',
    '{{if()}}',
  ]) {
    assert.throws(() => gateway.render(text, { parameters: { a: 1 } }));
  }
});
test('only fixed normalization patterns run in the offline IML adapter', () => {
  const context = {
    parameters: { value: '12.3-4 5', list: ['DE', 'CH'], company: { name: 'Acme', private: 'token' } },
  };
  assert.equal(gateway.render("{{replace(parameters.value, '/[ .-]/g', '')}}", context), '12345');
  assert.equal(gateway.render("{{contains(parameters.list, 'DE')}}", context), true);
  assert.equal(gateway.render("{{contains(parameters.list, 'D')}}", context), false);
  assert.deepEqual(gateway.render("{{pick(parameters.company, 'name', 'address')}}", context), {
    name: 'Acme',
  });
  assert.throws(() => gateway.render("{{replace(parameters.value, '/[0-9]/g', '')}}", context));
});
test('incomplete bundle tests are rejected even with a clean exit', () => {
  const required = ['contract valid', 'callback test'];
  const tap =
    'ok 1 - contract valid\nok 2 - callback test\n# tests 2\n# pass 2\n# fail 0\n# skipped 0\n# cancelled 0\n# todo 0\n';
  validateRuns(tap, required);
  for (const invalid of [
    '',
    tap.replace('callback', 'missing'),
    tap.replace('contract valid', 'callback test'),
    tap.replace('ok 2', 'not ok 2'),
    tap.replace('skipped 0', 'skipped 1'),
    tap.replace('pass 2', 'pass 1'),
  ])
    assert.throws(() => validateRuns(invalid, required));
});
