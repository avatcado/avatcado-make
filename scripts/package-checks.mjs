import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

export const scenarios = [
  'checkout',
  'correct-input',
  'custom-call',
  'customs',
  'delivery-history',
  'rates',
  'review-batch',
];
const moduleNames = [
  'validateVatNumber',
  'validateEoriNumber',
  'batchValidateVatNumbers',
  'asyncValidateVatNumber',
  'asyncBatchValidateVatNumbers',
  'listVatRates',
  'getVatRateByCountry',
  'getWebhookConfig',
  'putWebhookConfig',
  'deleteWebhookConfig',
  'testWebhook',
  'listWebhookDeliveries',
  'getWebhookDelivery',
  'replayWebhookDelivery',
  'makeApiCall',
];
const files = [
  'app.json',
  'base.iml.json',
  'groups.iml.json',
  'icon.png',
  'LICENSE',
  'README.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'docs/installation.md',
  'docs/scenarios.md',
  'docs/webhooks.md',
  'connection/connection.json',
  'connection/parameters.iml.json',
  'connection/api.iml.json',
  'receiver/verify.cjs',
  ...scenarios.map((name) => 'scenarios/' + name + '.json'),
  ...moduleNames.flatMap((name) =>
    [
      'module.json',
      'parameters.iml.json',
      'expect.iml.json',
      'api.iml.json',
      'interface.iml.json',
      'samples.iml.json',
    ].map((file) => 'modules/' + name + '/' + file),
  ),
].sort();

export function validatePackage(root) {
  const paths = [];
  function walk(dir) {
    for (const name of readdirSync(resolve(root, dir))) {
      const path = dir + name;
      const stat = lstatSync(resolve(root, path));
      assert.ok(!stat.isSymbolicLink(), 'Unexpected link in distribution');
      if (stat.isDirectory()) walk(path + '/');
      else {
        assert.ok(stat.isFile() && stat.size > 0 && stat.size <= 500000);
        paths.push(path);
      }
    }
  }
  walk('');
  assert.deepEqual(paths.sort(), files, 'Unexpected Make package files');
  for (const path of paths) {
    if (path === 'icon.png') continue;
    const text = readFileSync(resolve(root, path), 'utf8');
    assert.doesNotMatch(
      text,
      /avat_(live|test)_|whsec_|synthetic-webhook-key|Bearer\s+[A-Za-z0-9._-]{8,}|__IMTCONN__|\/Users\/|\/private\/tmp\//i,
    );
    if (path.endsWith('.json')) JSON.parse(text);
  }
  return paths;
}
export function validateRuns(report, required) {
  const names = [...report.matchAll(/^ok \d+ - (.+)$/gm)].map(([, name]) => name);
  assert.equal(new Set(names).size, names.length);
  assert.doesNotMatch(report, /^not ok /m);
  assert.ok(required.length > 0 && names.length >= required.length);
  for (const name of required) assert.ok(names.includes(name), 'Missing test ' + name);
  for (const type of ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo']) {
    const count = ['tests', 'pass'].includes(type) ? names.length : 0;
    assert.ok(report.split(/\r?\n/).includes('# ' + type + ' ' + count), 'Invalid ' + type + ' count');
  }
}
