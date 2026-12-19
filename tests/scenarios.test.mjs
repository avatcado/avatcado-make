import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateForman } from '@makehq/forman-schema';
import gateway from '../scripts/consumer.cjs';
const root = resolve(process.env.AVATCADO_TEST_APP || 'dist');
const app = gateway.load(root);
const fixture = JSON.parse(readFileSync('tests/fixtures/contract-v1.json', 'utf8'));
const cases = {
  checkout: ['valid'],
  customs: ['eori-eu', 'rate'],
  'review-batch': ['batch-mixed'],
  'delivery-history': ['deliveries'],
  rates: ['rates'],
  'custom-call': ['rate'],
  'correct-input': ['malformed'],
};
test('examples include only the reviewed inactive scenario blueprints', () => {
  assert.deepEqual(
    readdirSync(resolve(root, 'scenarios')).sort(),
    Object.keys(cases)
      .map((name) => name + '.json')
      .sort(),
  );
});
for (const [name, expected] of Object.entries(cases)) {
  test('scenario ' + name, async () => {
    const blueprint = JSON.parse(readFileSync(resolve(root, 'scenarios', name + '.json'), 'utf8'));
    assert.equal(blueprint.metadata.scenario.confidential, true);
    assert.equal(blueprint.metadata.scenario.dlq, false);
    assert.equal(blueprint.flow.length, expected.length);
    assert.doesNotMatch(
      JSON.stringify(blueprint),
      /token|__IMTCONN__|avat_(live|test)_|whsec_|https:|apiKey|Authorization/i,
    );
    const previous = {};
    const map = (value) =>
      typeof value === 'string'
        ? value.replace(/\{\{(\d+)\.(\w+)\}\}/g, (_, id, key) => previous[id][key])
        : value;
    for (const [index, step] of blueprint.flow.entries()) {
      const item = fixture.cases.find((c) => c.id === expected[index]);
      const id = step.module.split(':')[1];
      assert.equal(step.module, 'avatcado:' + (name === 'custom-call' ? 'makeApiCall' : item.operation));
      assert.equal(step.version, 1);
      assert.deepEqual(step.parameters, {});
      const fields = Object.fromEntries(Object.entries(step.mapper).map(([k, v]) => [k, map(v)]));
      if (index > 0) {
        const condition = step.filter.conditions[0][0];
        assert.equal(condition.o, 'text:equal');
        assert.equal(map(condition.a), condition.b);
        assert.equal(condition.b, 'valid');
      }
      const validation = await validateForman(fields, app.modules.get(id).expect);
      assert.equal(validation.valid, true, JSON.stringify(validation.errors));
      const request = gateway.request(app, id, validation.normalizedValues.default);
      assert.equal(request.method, item.request.method);
      assert.equal(request.url, 'https://api.avatcado.com' + item.request.path);
      assert.deepEqual(request.body, item.request.body);
      const result = gateway.respond(app, id, fields, item.response);
      if (name === 'correct-input') {
        assert.equal(result.error.status, 422);
        assert.match(result.error.message, /format/);
      } else {
        assert.ok(result.bundles.length);
        previous[step.id] = result.bundles[0];
        if (name === 'review-batch')
          assert.deepEqual(
            result.bundles.map((row) => row.outcome),
            ['valid', 'invalid', 'error', 'valid'],
          );
        if (name === 'customs' && index === 1) assert.equal(previous[step.id].standard_rate, 21);
        if (name === 'custom-call') assert.equal(previous[step.id].body.data.country_code, 'NL');
      }
    }
  });
}
