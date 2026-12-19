import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateForman } from '@makehq/forman-schema';
import gateway from '../scripts/consumer.cjs';

const fixture = JSON.parse(readFileSync('tests/fixtures/contract-v1.json', 'utf8'));
const root = resolve(process.env.AVATCADO_TEST_APP || 'dist');
const app = gateway.load(root);
const { verifyEvent } = await import(resolve(root, 'receiver/verify.cjs'));
const callbacks = fixture.cases.flatMap((item) => item.callbacks ?? []);

test('the 53 approved cases cover all 14 API operations and five signed callbacks', () => {
  assert.equal(fixture.version, 1);
  assert.equal(fixture.cases.length, 53);
  assert.equal(new Set(fixture.cases.map((item) => item.id)).size, 53);
  assert.equal(callbacks.length, 5);
  assert.equal(app.modules.size, 15);
  assert.deepEqual(
    new Set([...fixture.cases.map((item) => item.operation), 'makeApiCall']),
    new Set(app.modules.keys()),
  );
});

for (const item of fixture.cases) {
  test('contract ' + item.id, async () => {
    const fields = gateway.parameters(item);
    const module = app.modules.get(item.operation);
    const inputs = await validateForman(fields, module.expect);
    assert.equal(inputs.valid, true, JSON.stringify(inputs.errors));
    const request = gateway.request(app, item.operation, inputs.normalizedValues.default);
    assert.equal(request.url, 'https://api.avatcado.com' + item.request.path);
    assert.equal(request.method, item.request.method);
    assert.deepEqual(request.body, item.request.body);
    for (const [k, v] of Object.entries(item.request.headers)) assert.equal(request.headers[k], v);
    assert.equal(request.headers.authorization, 'Bearer avat_test_sdk_fixture');
    assert.equal(request.headers.accept, 'application/json');
    assert.equal(module.api.followRedirects, false);
    assert.equal(module.api.followAllRedirects, false);
    const result = gateway.respond(app, item.operation, fields, item.response);
    gateway.inspect(item, result);
    if (item.response.body.error) {
      assert.equal(result.error.status, item.response.status);
      assert.ok(result.error.message.includes(String(item.response.status)));
      assert.equal(result.error.message.includes(item.response.body.error.message), false);
      if (item.response.status === 429) {
        assert.equal(result.error.type, 'RuntimeError');
        assert.match(result.error.message, item.id === 'burst' ? /Short-term limit/ : /allowance/);
      }
      if (item.response.status === 422) assert.match(result.error.message, /format/);
      if (item.response.status === 503) assert.match(result.error.message, /unavailable/);
    } else {
      assert.equal(result.error, undefined);
      for (const row of result.bundles) {
        for (const key of Object.keys(row))
          assert.ok(
            module.interface.some((field) => field.name === key),
            key,
          );
      }
      if (item.id === 'batch-mixed')
        assert.deepEqual(
          result.bundles.map((row) => row.outcome),
          ['valid', 'invalid', 'error', 'valid'],
        );
      if (item.id === 'async-rejected') assert.equal(result.bundles[0].outcome, 'rejected');
      if (item.id === 'async-batch') assert.equal(result.bundles[0].outcome, 'partial');
    }
    assert.doesNotMatch(
      JSON.stringify(result),
      /synthetic-webhook-key|signing_secret|request_headers|request_payload|response_body|sha256=|avat_test_sdk_fixture|https:\/\/webhooks/,
    );
  });
}

for (const event of callbacks) {
  test('callback ' + event.headers['x-avatcado-delivery-id'], () => {
    const now = Number(event.headers['x-avatcado-timestamp']);
    const body = Buffer.from(event.body);
    const verified = verifyEvent(body, event.headers, fixture.webhook_secret, now);
    assert.equal(verified.event, JSON.parse(event.body).event);
    assert.equal(verified.eventKey === null, verified.event === 'test');
    assert.throws(() =>
      verifyEvent(Buffer.from(event.body + ' '), event.headers, fixture.webhook_secret, now),
    );
    for (const delta of [301, -301])
      assert.throws(() => verifyEvent(body, event.headers, fixture.webhook_secret, now + delta));
    assert.throws(() =>
      verifyEvent(body, { ...event.headers, 'x-vatly-event': 'invalid' }, fixture.webhook_secret, now),
    );
    assert.throws(() => verifyEvent(body, event.headers, 'wrong', now));
  });
}
