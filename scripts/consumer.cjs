// Offline test adapter for the IML subset emitted by the connector.
// Runs in a guest with the unpacked candidate and a local contract.json.
'use strict';
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const origin = 'https://api.avatcado.com';
const key = 'avat_test_sdk_fixture';

function gatewayUrl(value) {
  assert.match(value, /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/);
  assert.ok(Number(value.split(':').at(-1)) <= 65535);
  return value;
}
function load(root) {
  const read = (file) => JSON.parse(readFileSync(resolve(root, file), 'utf8'));
  const modules = new Map();
  for (const name of readdirSync(resolve(root, 'modules'))) {
    assert.match(name, /^[a-zA-Z][a-zA-Z0-9]{2,47}$/);
    const dir = 'modules/' + name + '/';
    const descriptor = read(dir + 'module.json');
    assert.equal(descriptor.name, name);
    const sections = {};
    for (const section of ['api', 'expect', 'interface', 'parameters'])
      sections[section] = read(dir + section + '.iml.json');
    modules.set(name, { descriptor, ...sections });
  }
  const connection = {
    descriptor: read('connection/connection.json'),
    parameters: read('connection/parameters.iml.json'),
    api: read('connection/api.iml.json'),
  };
  return {
    descriptor: read('app.json'),
    groups: read('groups.iml.json'),
    base: read('base.iml.json'),
    connection,
    modules,
  };
}

function parameters({ operation, request }) {
  const url = new URL(request.path, origin);
  const result = { requestId: request.headers['x-request-id'] };
  const values = { ...Object.fromEntries(url.searchParams), ...request.body };
  for (const [name, value] of Object.entries(values)) {
    if (name === 'limit') result.pageSize = Number(value);
    else if (['cache', 'fallback'].includes(name)) result[name] = String(value) === 'true';
    else result[name.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
  }
  if (operation === 'getVatRateByCountry') result.countryCode = url.pathname.split('/')[3];
  if (['getWebhookDelivery', 'replayWebhookDelivery'].includes(operation))
    result.deliveryId = url.pathname.split('/')[4];
  if (['listWebhookDeliveries', 'batchValidateVatNumbers', 'listVatRates'].includes(operation))
    result.limit = 50;
  return result;
}

// Make arrays use one-based indexes, with negative indexes from the end.
function get(value, path) {
  for (const field of String(path)
    .replace(/\[(-?\d+)\]/g, '.$1')
    .split('.')) {
    if (value == null) return undefined;
    if (Array.isArray(value) && /^-?\d+$/.test(field)) {
      const number = Number(field);
      value = value.at(number > 0 ? number - 1 : number);
    } else value = Object.hasOwn(value, field) ? value[field] : undefined;
  }
  return value;
}
// Never compile an expression or a regular expression supplied by the app.
const patterns = new Map(
  [/[ .-]/g, /(MWST|TVA|IVA|MVA)$/, /^(CHE|LI)(?=[0-9])/, /^ABN(?=[0-9])/, /^EL(?=[0-9])/].map(
    (pattern) => [String(pattern), pattern],
  ),
);
const functions = {
  get,
  contains: (list, value) => Array.isArray(list) && list.includes(value),
  pick: (value, ...keys) =>
    value == null
      ? value
      : Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key))),
  replace: (value, search, replacement) => {
    assert.ok(patterns.has(search), 'Unknown normalization pattern');
    return value.replace(patterns.get(search), () => replacement);
  },
  if: (condition, yes, no) => (condition ? yes : no),
  ifempty: (value, backup) => (value == null || value === '' ? backup : value),
  length: (value) => value?.length,
  upper: (value) => value.toUpperCase(),
  split: (text, delimiter) => text?.split(delimiter),
  last: (list) => list?.at(-1),
  parseDate: (value, format) => {
    if (value == null) return undefined;
    assert.equal(format, 'YYYY-MM-DDTHH:mm:ss.SSSZ');
    return new Date(value).toISOString();
  },
  map: (list, field) => list.map((item) => get(item, field)),
  toCollection: (list, k, v) => Object.fromEntries((list ?? []).map((item) => [item[k], item[v]])),
};

const operators = {
  '||': [1, (a, b) => a || b],
  '&&': [2, (a, b) => a && b],
  '==': [3, (a, b) => a === b],
  '!=': [3, (a, b) => a !== b],
  '>': [4, (a, b) => a > b],
  '+': [5, (a, b) => a + b],
};

// Parse only the supported names, literals and operators. Never evaluate
// strings from a package as JavaScript or substitute workflow values as code.
function expression(source, context) {
  const pattern = /\s*('[^'\\]*'|\d+|[A-Za-z_]\w*(?:\.\w+|\[-?\d+\])*|==|!=|&&|\|\||[+!>(),])/y;
  const tokens = [];
  let cursor = 0;
  while (cursor < source.length) {
    const match = pattern.exec(source);
    assert.ok(match, 'Unsupported IML syntax');
    tokens.push(match[1]);
    cursor = pattern.lastIndex;
  }
  let position = 0;
  function primary() {
    const token = tokens[position++];
    assert.ok(token);
    if (token === '!') return !primary();
    if (token === '(') {
      const value = read();
      assert.equal(tokens[position++], ')');
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1);
    if (/^\d+$/.test(token)) return Number(token);
    if (['true', 'false', 'null'].includes(token)) return JSON.parse(token);
    if (tokens[position] === '(') {
      assert.ok(Object.hasOwn(functions, token), 'Unknown IML function');
      position++;
      const args = [read()];
      while (tokens[position] === ',') {
        position++;
        args.push(read());
      }
      assert.equal(tokens[position++], ')');
      return functions[token](...args);
    }
    assert.match(token, /^(?:body|item|headers|parameters|connection|statusCode)(?:\.|$)/);
    return get(context, token);
  }
  function read(min = 1) {
    let left = primary();
    while (Object.hasOwn(operators, tokens[position])) {
      const [rank, apply] = operators[tokens[position]];
      if (rank < min) break;
      position++;
      left = apply(left, read(rank + 1));
    }
    return left;
  }
  const result = read();
  assert.equal(position, tokens.length);
  return result;
}

function render(value, context) {
  if (Array.isArray(value)) return value.map((item) => render(item, context));
  if (value && typeof value === 'object') {
    const result = {};
    for (const [name, source] of Object.entries(value)) {
      const resolved = render(source, context);
      if (name === '{{...}}') {
        for (const [k, v] of Object.entries(resolved)) {
          assert.match(k, /^[a-z][a-z0-9_]*$/);
          result[k] = v;
        }
      } else if (resolved !== undefined) result[name] = resolved;
    }
    return result;
  }
  if (typeof value !== 'string') return value;
  const pure = /^\{\{([^{}]+)\}\}$/.exec(value);
  if (pure) return expression(pure[1].trim(), context);
  return value.replace(/\{\{([^{}]+)\}\}/g, (_, code) => String(expression(code.trim(), context) ?? ''));
}

function request(app, name, fields, page = {}) {
  const { api } = app.modules.get(name);
  assert.equal(app.base.baseUrl, origin);
  assert.equal(api.followRedirects, false);
  assert.equal(api.followAllRedirects, false);
  const context = { connection: { apiKey: key }, parameters: fields };
  const path = render(api.url, context);
  const url = new URL(path.startsWith('/') ? origin + path : path);
  assert.equal(url.origin, origin);
  assert.equal(url.username + url.password + url.hash, '');
  url.pathname = url.pathname.replace(/^\/\//, '/');
  const query = { ...render(api.qs ?? {}, context), ...page };
  for (const [key, value] of Object.entries(query)) url.searchParams.append(key, value);
  const headers = render({ ...app.base.headers, ...api.headers }, context);
  assert.equal(headers.authorization, 'Bearer ' + key);
  const body = render(api.body, context);
  if (body !== undefined && api.type === 'json') headers['content-type'] = 'application/json';
  return {
    method: render(api.method, context),
    url: url.href,
    headers,
    ...(body !== undefined ? { body: api.type === 'text' ? JSON.parse(body) : body } : {}),
  };
}

function responseContext(reply, fields = {}) {
  return {
    statusCode: reply.status,
    body: reply.body,
    headers: reply.headers ?? {},
    parameters: fields,
  };
}

function connection(app, reply) {
  const { api } = app.connection;
  const headers = render(api.headers, { parameters: { apiKey: key } });
  assert.equal(headers.authorization, 'Bearer ' + key);
  return {
    valid: reply.status < 400 && Boolean(render(api.response.valid.condition, responseContext(reply))),
  };
}

function respond(app, name, fields, reply) {
  const { api } = app.modules.get(name);
  const context = responseContext(reply, fields);
  const { response, pagination } = api;
  if (reply.status >= 400 || !render(response.valid.condition, context)) {
    const policy =
      reply.status < 400 ? response.valid : (response.error[reply.status] ?? response.error);
    return {
      error: {
        status: reply.status,
        message: render(policy.message, context),
        type: render(policy.type, context),
      },
    };
  }
  const list = response.iterate ? render(response.iterate, context) : [undefined];
  assert.ok(Array.isArray(list));
  const limit = response.iterate ? render(response.limit, context) : 1;
  const bundles = list.slice(0, limit).map((item) => render(response.output, { ...context, item }));
  const next =
    pagination && bundles.length < limit && render(pagination.condition, context)
      ? request(app, name, fields, render(pagination.qs, context))
      : undefined;
  return { bundles, next };
}

function inspect(item, result) {
  const { status, body, headers } = item.response;
  assert.doesNotMatch(
    JSON.stringify(result),
    /signing_secret|request_headers|request_payload|response_body|sha256=|synthetic-webhook-key|avat_test_sdk_fixture/,
  );
  if (body.error) {
    assert.equal(result.error.status, status);
    assert.equal(result.bundles, undefined);
    if (status === 429) assert.equal(result.error.type, 'RuntimeError');
    return;
  }
  const data = body.data;
  const rows = result.bundles;
  const expected = data.deliveries ?? data.results ?? (Array.isArray(data) ? data : [data]);
  assert.equal(rows.length, expected.length);
  for (const [index, row] of rows.entries()) {
    const value = expected[index];
    assert.equal(row.request_id, body.meta.request_id);
    assert.equal(row.remaining, headers['x-ratelimit-remaining']);
    if (value.error) {
      assert.equal(row.code, value.error.code);
      assert.equal(row.outcome, 'error');
      continue;
    }
    const entity = value.data ?? value;
    const meta = value.meta ?? body.meta;
    if (typeof entity.valid === 'boolean') {
      const review = meta.stale || meta.source_status === 'fallback';
      assert.equal(row.outcome, review ? 'review' : entity.valid ? 'valid' : 'invalid');
      for (const k of ['source', 'source_status', 'cached', 'stale']) assert.equal(row[k], meta[k]);
    }
    for (const [field, fieldValue] of Object.entries(entity)) {
      if (['signing_secret', 'request_headers', 'request_payload', 'response_body'].includes(field))
        assert.equal(row[field], undefined);
      else if (field === 'url') assert.equal(row.receiver_host, new URL(fieldValue).host);
      else if (field === 'request_id') assert.equal(row.job_id, fieldValue);
      else if (field === 'rejected') {
        assert.deepEqual(
          row.rejected_numbers,
          fieldValue.map((row) => row.vat_number),
        );
        assert.deepEqual(
          row.rejected_codes,
          fieldValue.map((row) => row.error.code),
        );
      } else assert.deepEqual(row[field], fieldValue);
    }
  }
}

async function run() {
  const base = gatewayUrl(process.env.AVATCADO_BASE_URL);
  const app = load(process.cwd());
  const fixture = JSON.parse(readFileSync('contract.json', 'utf8'));
  assert.equal(fixture.version, 1);
  assert.equal(fixture.cases.length, 53);
  const { verifyEvent } = require(resolve('receiver/verify.cjs'));
  await Promise.all(
    fixture.cases.map(async (item) => {
      const fields = parameters(item);
      const spec = request(app, item.operation, fields);
      assert.equal(spec.url, origin + item.request.path);
      assert.equal(spec.method, item.request.method);
      assert.deepEqual(spec.body, item.request.body);
      const reply = await fetch(base + spec.url.slice(origin.length), {
        method: spec.method,
        headers: spec.headers,
        body: JSON.stringify(spec.body),
        redirect: 'error',
        signal: AbortSignal.timeout(300000),
      });
      assert.equal(reply.status, item.response.status);
      inspect(
        item,
        respond(app, item.operation, fields, {
          status: reply.status,
          headers: Object.fromEntries(reply.headers),
          body: await reply.json(),
        }),
      );
    }),
  );
  const response = await fetch(base + '/__sdk/callbacks', {
    headers: { authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200);
  const events = await response.json();
  assert.equal(events.length, 5);
  assert.deepEqual(
    events,
    fixture.cases.flatMap((item) => item.callbacks ?? []),
  );
  for (const { body, headers } of events) {
    const now = Number(headers['x-avatcado-timestamp']);
    const verify = (text, time) => verifyEvent(Buffer.from(text), headers, fixture.webhook_secret, time);
    assert.equal(verify(body, now).event, JSON.parse(body).event);
    assert.throws(() => verify(body + ' ', now));
    assert.throws(() => verify(body, now + 301));
  }
}
module.exports = { load, parameters, request, connection, respond, inspect, gatewayUrl, render };
if (require.main === module)
  run().catch(() => {
    console.error('Installed Make app failed the gateway checks.');
    process.exitCode = 1;
  });
