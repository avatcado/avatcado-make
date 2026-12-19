import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { resolve } from 'node:path';
import { validateForman } from '@makehq/forman-schema';
import gateway from '../scripts/consumer.cjs';

const root = resolve(process.env.AVATCADO_TEST_APP || 'dist');
const app = gateway.load(root);
const fixture = JSON.parse(readFileSync('tests/fixtures/contract-v1.json', 'utf8'));
const get = (id) => structuredClone(fixture.cases.find((item) => item.id === id));
const { verifyEvent } = await import(resolve(root, 'receiver/verify.cjs'));

function event(type) {
  const callback = fixture.cases
    .flatMap((item) => item.callbacks ?? [])
    .find((item) => item.headers['x-avatcado-event'] === type);
  return JSON.parse(callback.body);
}
function signed(payload) {
  const now = 1768478400;
  const body = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload));
  const signature = createHmac('sha256', fixture.webhook_secret)
    .update(now + '.')
    .update(body)
    .digest('hex');
  return verifyEvent(
    body,
    {
      'x-avatcado-timestamp': String(now),
      'x-avatcado-signature': 'sha256=' + signature,
    },
    fixture.webhook_secret,
    now,
  );
}

test('signed callbacks reject ambiguous JSON and contradictory identities', () => {
  const raw = JSON.stringify(event('validation.completed'));
  assert.throws(
    () => signed(raw.replace('"valid":', '"\\u0076alid":false,"valid":')),
    /Rejected webhook/,
  );
  for (const [type, change] of [
    [
      'test',
      (e) => {
        e.data.message = ' ';
      },
    ],
    [
      'validation.completed',
      (e) => {
        e.error = event('validation.failed').error;
      },
    ],
    [
      'validation.completed',
      (e) => {
        e.data.country_code = 'GB';
      },
    ],
    [
      'validation.completed',
      (e) => {
        e.meta.cached = 'false';
      },
    ],
    [
      'validation.failed',
      (e) => {
        e.data.valid = true;
      },
    ],
    [
      'validation.failed',
      (e) => {
        e.error.vat_number = 'FR11111111111';
      },
    ],
    [
      'validation.failed',
      (e) => {
        e.error.code = '';
      },
    ],
    [
      'validation.failed',
      (e) => {
        e.created_at = '1';
      },
    ],
  ]) {
    const body = event(type);
    change(body);
    assert.throws(() => signed(body), /Rejected webhook/);
  }
});

test('signed batches reconcile success and failure rows including legacy metadata', () => {
  for (const change of [
    (data) => {
      data.summary.failed = 0;
      data.summary.succeeded = 2;
    },
    (data) => {
      data.results[0].data.valid = 'false';
    },
    (data) => {
      data.results[0].error = data.results[1].error;
    },
    (data) => {
      data.results[1].error.vat_number = 'FR11111111111';
    },
    (data) => {
      data.results[1].error.code = null;
    },
    (data) => {
      data.results[0] = null;
    },
    (data) => {
      data.results = [];
      data.summary = { total: 0, failed: 0, succeeded: 0 };
    },
  ]) {
    const body = event('batch.completed');
    change(body.data);
    assert.throws(() => signed(body), /Rejected webhook/);
  }
  const body = event('batch.completed');
  body.data.results[0].meta = {};
  body.data.results[0].data.company = null;
  body.data.results[0].data.valid = false;
  const result = signed(body);
  assert.deepEqual(result.data.results[0], body.data.results[0]);
  assert.equal(result.eventKey, 'batch:' + body.data.batch_id);
});

test('verified callbacks project known fields and exclude receiver diagnostics', () => {
  for (const type of ['test', 'validation.completed', 'validation.failed', 'batch.completed']) {
    const body = event(type);
    body.data.signing_secret = 'private';
    if (body.meta) body.meta.request_headers = 'private';
    if (body.data.company) body.data.company.additional = 'private';
    if (body.error) body.error.message = 'private';
    if (body.data.results) {
      body.data.summary.additional = 'private';
      body.data.results[0].data.company.additional = 'private';
      body.data.results[0].meta.response_body = 'private';
      body.data.results[1].error.message = 'private';
    }
    const result = signed(body);
    assert.doesNotMatch(JSON.stringify(result), /private/);
    if (type === 'batch.completed') {
      assert.equal(result.data.results[1].error.code, body.data.results[1].error.code);
      assert.equal(result.data.results[0].data.company.name, body.data.results[0].data.company.name);
    }
  }
  const body = event('test');
  body.data.message = 'A colon inside a string: "\\" : "';
  assert.equal(signed(body).data.message, body.data.message);
});

test('credential validation uses one password field, a read-only endpoint and protected logs', async () => {
  const { connection, base } = app;
  assert.equal(connection.descriptor.type, 'basic');
  assert.equal(connection.parameters.length, 1);
  assert.equal(connection.parameters[0].type, 'password');
  assert.equal((await validateForman({}, connection.parameters)).valid, false);
  assert.equal(connection.api.url, 'https://api.avatcado.com/v1/rates');
  assert.equal(connection.api.headers.authorization, 'Bearer {{parameters.apiKey}}');
  assert.equal(base.headers.authorization, 'Bearer {{connection.apiKey}}');
  assert.equal(connection.api.method, 'GET');
  assert.equal(connection.api.followRedirects, false);
  for (const layer of [base, connection.api]) {
    assert.ok(layer.log.sanitize.includes('request.headers.authorization'));
    assert.ok(layer.log.sanitize.includes('request.body'));
    assert.ok(layer.log.sanitize.includes('response.body'));
    assert.ok(layer.response.error['401']);
  }
  assert.equal(gateway.connection(app, get('rates').response).valid, true);
  assert.equal(gateway.connection(app, get('auth').response).valid, false);
  assert.equal(gateway.connection(app, { status: 200, body: {} }).valid, false);
});

test('each module is reachable through exactly one group and defines native output metadata', () => {
  assert.equal(app.descriptor.private, true);
  assert.deepEqual(app.groups.flatMap((group) => group.modules).sort(), [...app.modules.keys()].sort());
  assert.equal(app.modules.get('makeApiCall').descriptor.typeId, 12);
  for (const [name, module] of app.modules) {
    assert.match(name, /^[a-zA-Z][a-zA-Z0-9]{2,47}$/);
    assert.equal(module.descriptor.moduleInitMode, 'blank');
    assert.equal(module.parameters.length, 0);
    assert.ok(module.interface.length && module.expect.length);
    assert.equal(module.api.repeat, undefined);
    for (const [status, problem] of Object.entries(module.api.response.error)) {
      if (/^\d+$/.test(status))
        assert.ok(['RuntimeError', 'ConnectionError', 'RateLimitError'].includes(problem.type));
    }
    if (module.descriptor.typeId === 9) {
      assert.equal(module.api.response.limit, '{{parameters.limit}}');
      assert.ok(module.api.response.iterate);
      assert.ok(module.expect.some((field) => field.name === 'limit'));
    }
  }
});

test('no redirects, empty responses or missing decision fields become a registration result', () => {
  const validCase = get('valid');
  const { operation, response } = validCase;
  const fields = gateway.parameters(validCase);
  for (const status of [301, 302, 307, 308, 204]) {
    assert.ok(gateway.respond(app, operation, fields, { ...response, status }).error);
  }
  for (const valid of ['false', null, 0, undefined]) {
    const sample = get('valid');
    sample.response.body.data.valid = valid;
    assert.ok(gateway.respond(app, operation, fields, sample.response).error);
  }
  for (const source of ['unavailable', 'degraded', 'future_source']) {
    const sample = get('valid');
    sample.response.body.meta.source_status = source;
    assert.equal(gateway.respond(app, operation, fields, sample.response).bundles[0].outcome, 'review');
  }
});

function respond(item, parameters = gateway.parameters(item)) {
  return gateway.respond(app, item.operation, parameters, item.response);
}

test('simulation markers survive single and mixed results without passing through private company fields', () => {
  for (const id of ['valid', 'invalid', 'eori-eu', 'fallback', 'batch-mixed']) {
    const sample = get(id);
    const data = sample.response.body.data;
    const registration = data.results?.[0].data ?? data;
    if (registration.company) registration.company.signing_secret = 'private';
    const { bundles } = respond(sample);
    assert.ok(bundles.every((row) => row.simulated === true));
    assert.doesNotMatch(JSON.stringify(bundles), /private/);
  }
  const sample = get('valid');
  delete sample.response.body.meta.mode;
  assert.equal(respond(sample).bundles[0].simulated, true);
  assert.equal(respond(sample).bundles[0].outcome, 'review');
  sample.response.body.meta.source = 'vies';
  assert.equal(respond(sample).bundles[0].simulated, false);
  assert.equal(respond(sample).bundles[0].outcome, 'valid');
});

test('only consistent registry and cache metadata can resolve a registration decision', () => {
  for (const [id, source] of [
    ['valid', 'vies'],
    ['gst', 'abr'],
    ['not-registered', 'bfs'],
    ['eori-eu', 'ec_eos'],
    ['eori-uk', 'hmrc'],
  ]) {
    const sample = get(id);
    const { meta, data } = sample.response.body;
    delete meta.mode;
    meta.source = source;
    const expected = data.valid ? 'valid' : 'invalid';
    assert.equal(respond(sample).bundles[0].outcome, expected);
    for (const changed of [
      { source: 'unknown' },
      { source: 'test' },
      { source: undefined },
      { mode: 'unknown' },
      { mode: 'test' },
      { cached: true },
      { cached: undefined },
      { cached_at: data.requested_at },
      { source_status: 'cached' },
      { source_status: 'cached', cached: true },
    ]) {
      sample.response.body.meta = { ...meta, ...changed };
      assert.equal(respond(sample).bundles[0].outcome, 'review', JSON.stringify(changed));
    }
    sample.response.body.meta = {
      ...meta,
      source_status: 'cached',
      cached: true,
      cached_at: data.requested_at,
    };
    assert.equal(respond(sample).bundles[0].outcome, expected);
  }
});

test('returned identifiers must match the request including normalized aliases', () => {
  for (const [id, key, wrong] of [
    ['valid', 'vat_number', 'DE000000000'],
    ['async', 'vat_number', 'DE000000000'],
    ['eori-eu', 'eori_number', 'NL000000000'],
    ['rate', 'country_code', 'BE'],
    ['delivery', 'id', '00000000-0000-4000-8000-000000000003'],
    ['valid', 'country_code', 'AT'],
    ['eori-eu', 'country_code', 'AT'],
  ]) {
    const sample = get(id);
    sample.response.body.data[key] = wrong;
    assert.ok(respond(sample).error, id + ' ' + key);
  }
  for (const [id, input, number, country] of [
    ['valid', 'de 111.111-111', 'DE111111111', 'DE'],
    ['gst', 'ABN 51824753556', 'AU51824753556', 'AU'],
    ['not-registered', 'CHE-222.222.225 TVA', 'CH222222225', 'CH'],
    ['not-registered', 'LI 222222225', 'CH222222225', 'LI'],
    ['eori-eu', 'EL111111111', 'GR111111111', 'GR'],
  ]) {
    const sample = get(id);
    const eori = id === 'eori-eu';
    sample.response.body.data[eori ? 'eori_number' : 'vat_number'] = number;
    sample.response.body.data.country_code = country;
    assert.equal(
      respond(sample, { [eori ? 'eoriNumber' : 'vatNumber']: input }).bundles[0].outcome,
      sample.response.body.data.valid ? 'valid' : 'invalid',
    );
  }
});

test('bulk replies must account for the submitted size and carry a recognizable item', () => {
  for (const [id, change] of [
    [
      'batch-mixed',
      (data) => {
        data.results.pop();
        data.summary.total--;
        data.summary.succeeded--;
      },
    ],
    [
      'batch-mixed',
      (data) => {
        data.summary.failed++;
      },
    ],
    [
      'batch-mixed',
      (data) => {
        data.summary.failed = -1;
        data.summary.succeeded = 5;
      },
    ],
    [
      'async-batch',
      (data) => {
        data.total--;
        data.accepted--;
      },
    ],
  ]) {
    const sample = get(id);
    change(sample.response.body.data);
    assert.ok(respond(sample).error, id);
  }
  for (const change of [
    (row) => {
      row.data.vat_number = 'DE222222222';
    },
    (row) => {
      row.data.country_code = 'AT';
    },
    (row) => {
      delete row.data.requested_at;
    },
    (row) => {
      row.meta.source = 'unknown';
    },
    (row) => {
      row.meta.cached = true;
    },
  ]) {
    const sample = get('batch-mixed');
    change(sample.response.body.data.results[0]);
    assert.equal(respond(sample).bundles[0].outcome, 'review');
  }
});

test('server failures on writes do not request an automatic retry', () => {
  for (const item of fixture.cases.filter((item) => item.request.method !== 'GET')) {
    const result = gateway.respond(
      app,
      item.operation,
      {},
      { status: 503, headers: {}, body: { error: { message: 'private', code: 'secret' } } },
    );
    assert.equal(result.error.type, 'RuntimeError');
    assert.doesNotMatch(result.error.message, /private|secret/);
  }
  const sample = get('hooks-test');
  sample.response.body.data.success = false;
  assert.equal(
    gateway.respond(app, sample.operation, {}, sample.response).bundles[0].outcome,
    'delivery_failed',
  );
});

test('delivery pages retain status, advance by the last ID and stop when exhausted', () => {
  const sample = get('deliveries');
  sample.response.body.data.has_more = true;
  const settings = { pageSize: 1, status: 'success', limit: 3 };
  const next = gateway.respond(app, sample.operation, settings, sample.response).next;
  assert.equal(
    next.url,
    'https://api.avatcado.com/v1/webhooks/deliveries?limit=1&status=success&cursor=' +
      sample.response.body.data.deliveries[0].id,
  );
  assert.equal(
    gateway.respond(app, sample.operation, settings, get('deliveries').response).next,
    undefined,
  );
  sample.response.body.data.deliveries = [];
  assert.ok(gateway.respond(app, sample.operation, settings, sample.response).error);
});

test('the official field validator rejects unsafe paths, malformed headers and excessive batches', async () => {
  for (const [module, fields] of [
    ['getVatRateByCountry', { countryCode: '../' }],
    ['validateVatNumber', { vatNumber: 'DE111111111', requestId: 'private\nvalue' }],
    ['getWebhookDelivery', { deliveryId: '../api' }],
    ['putWebhookConfig', { url: 'http://example.test/' }],
    ['putWebhookConfig', { url: 'https://user:pass@example.test' }],
    ['batchValidateVatNumbers', { vatNumbers: Array(51).fill('DE1'), limit: 50 }],
    ['asyncBatchValidateVatNumbers', { vatNumbers: Array(1001).fill('DE1') }],
    ['listWebhookDeliveries', { pageSize: 51, limit: 10 }],
    ['listWebhookDeliveries', { status: 'any', limit: 10 }],
    ...[
      'https://other.invalid',
      '//other.invalid',
      '/v1/webhooks/config',
      '/v1/rates/../webhooks/config',
      '/internal',
      '/v1/rates?password=x',
    ].map((url) => ['makeApiCall', { url, method: 'GET' }]),
  ])
    assert.equal((await validateForman(fields, app.modules.get(module).expect)).valid, false, module);
});

test('universal queries and JSON requests stay on the Avatcado origin', () => {
  const fields = {
    method: 'GET',
    url: '/v1/validate',
    query: [{ key: 'vat_number', value: 'DE111111111' }],
  };
  assert.equal(
    gateway.request(app, 'makeApiCall', fields).url,
    'https://api.avatcado.com/v1/validate?vat_number=DE111111111',
  );
  const body = { vat_numbers: ['DE111111111', 'DE000000000'] };
  const post = gateway.request(app, 'makeApiCall', {
    method: 'POST',
    url: '/v1/validate/batch',
    body: JSON.stringify(body),
  });
  assert.equal(post.url, 'https://api.avatcado.com/v1/validate/batch');
  assert.equal(post.method, 'POST');
  assert.deepEqual(post.body, body);
  assert.equal(post.headers.authorization, 'Bearer avat_test_sdk_fixture');
});

test('the offline runner accepts only a literal loopback origin', () => {
  assert.equal(gateway.gatewayUrl('http://127.0.0.1:8800'), 'http://127.0.0.1:8800');
  for (const value of [
    undefined,
    'https://api.avatcado.com',
    'http://localhost:8800',
    'http://127.0.0.1:0',
    'http://127.0.0.1:65536',
    'http://127.0.0.1:8800/',
  ])
    assert.throws(() => gateway.gatewayUrl(value));
});

test('a verification secret, exact bytes and unambiguous signature fields are required', () => {
  const event = fixture.cases.flatMap((item) => item.callbacks ?? [])[0];
  const raw = Buffer.from(event.body);
  const now = Number(event.headers['x-avatcado-timestamp']);
  const check = (body, headers, secret = fixture.webhook_secret) =>
    verifyEvent(body, headers, secret, now);
  assert.throws(() => check(event.body, event.headers));
  assert.throws(() => check(raw, event.headers, ''));
  assert.throws(() => check(raw, { ...event.headers, 'x-avatcado-signature': ['a', 'b'] }));
  assert.throws(() => check(raw, { ...event.headers, 'X-Avatcado-Timestamp': String(now) }));
  const legacy = Object.fromEntries(
    Object.entries(event.headers).filter(([name]) => name.startsWith('x-vatly-')),
  );
  assert.equal(check(raw, legacy).event, 'test');
});

test('delivery reports discard userinfo, paths, query strings and fragments', () => {
  for (const url of [
    'https://private@example.test/a?token=private',
    'https://example.test?token=private',
    'https://example.test#private',
  ]) {
    for (const id of ['hooks-read', 'delivery', 'deliveries']) {
      const sample = get(id);
      const data = sample.response.body.data;
      (data.deliveries?.[0] ?? data).url = url;
      const row = gateway.respond(app, sample.operation, gateway.parameters(sample), sample.response)
        .bundles[0];
      assert.equal(row.receiver_host, 'example.test');
      assert.doesNotMatch(JSON.stringify(row), /private/);
    }
  }
});

test('unexpected universal response shapes never reveal secret fields', () => {
  const fields = { method: 'GET', url: '/v1/rates/NL' };
  for (const key of [
    'signing_secret',
    'request_headers',
    'request_payload',
    'response_body',
    'deliveries',
    'url',
  ]) {
    const sample = get('rate');
    sample.response.body.data[key] = 'private';
    const result = gateway.respond(app, 'makeApiCall', fields, sample.response);
    assert.ok(result.error, key);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});

test('a custom validation keeps its test mode and cache evidence without raw metadata', () => {
  for (const id of ['valid', 'stale', 'fallback', 'batch-mixed']) {
    const sample = get(id);
    const meta = sample.response.body.meta;
    meta.response_body = 'private';
    const fields = { method: sample.request.method, url: sample.request.path.split('?')[0] };
    const row = gateway.respond(app, 'makeApiCall', fields, sample.response).bundles[0];
    for (const key of [
      'mode',
      'source',
      'source_status',
      'cached',
      'stale',
      'cached_at',
      'request_id',
    ]) {
      assert.equal(row.body.meta[key], meta[key]);
    }
    assert.doesNotMatch(JSON.stringify(row), /private/);
  }
});
