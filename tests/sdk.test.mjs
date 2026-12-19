import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { verifyDefinition } from '../scripts/verify-sdk.mjs';

const root = resolve(process.env.AVATCADO_TEST_APP || 'dist');

test('the official SDK maps the package to private app components with no external transport', async () => {
  const result = await verifyDefinition(root);
  assert.deepEqual(result, { modules: 15, sections: 79, connectionCount: 1, icons: 1 });
});
test('all generated samples are single safe bundles using declared output fields', () => {
  const groups = JSON.parse(readFileSync(resolve(root, 'groups.iml.json'), 'utf8'));
  for (const name of groups.flatMap((item) => item.modules)) {
    const folder = resolve(root, 'modules', name);
    const sample = JSON.parse(readFileSync(resolve(folder, 'samples.iml.json'), 'utf8'));
    const outputs = JSON.parse(readFileSync(resolve(folder, 'interface.iml.json'), 'utf8'));
    assert.equal(Array.isArray(sample), false);
    assert.ok(Object.keys(sample).length > 0);
    const fields = outputs.map((o) => o.name);
    for (const key of Object.keys(sample)) assert.ok(fields.includes(key), key);
    assert.doesNotMatch(
      JSON.stringify(sample),
      /avat_test_|avat_live_|whsec_|synthetic-webhook-key|signing_secret|request_payload|response_body|https:\/\/webhooks/,
    );
  }
});
