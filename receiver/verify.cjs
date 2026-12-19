// Use on the trusted receiver, before parsing or forwarding an event to Make.
// Node.js 24+. Keep the secret and deduplication store on this server.
'use strict';
const { createHmac, timingSafeEqual } = require('node:crypto');

function requireValid(value) {
  if (!value) throw new Error('Rejected webhook.');
}
function object(value) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value));
  return value;
}
function text(value) {
  requireValid(typeof value === 'string' && value.trim().length > 0);
  return value;
}
function flag(value) {
  requireValid(typeof value === 'boolean');
  return value;
}
function timestamp(value) {
  requireValid(/^\d{4}-\d\d-\d\dT/.test(text(value)) && Number.isFinite(Date.parse(value)));
  return value;
}
// JSON.parse keeps the last value for duplicate keys, including escaped spellings.
// Check the number of object members before any parsed field reaches a scenario.
function signedJson(source) {
  let members = 0;
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === '"') quoted = !quoted;
    else if (!quoted && source[i] === ':') members++;
  }
  const parsed = JSON.parse(source, (_, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value))
      members -= Object.keys(value).length;
    return value;
  });
  requireValid(members === 0);
  return object(parsed);
}
function metadata(meta, partial = false) {
  object(meta);
  const output = {};
  for (const [field, parse] of Object.entries({
    source: text,
    source_status: text,
    cached: flag,
    stale: flag,
  })) {
    if (!partial || Object.hasOwn(meta, field)) output[field] = parse(meta[field]);
  }
  if (Object.hasOwn(meta, 'cached_at')) output.cached_at = timestamp(meta.cached_at);
  return output;
}
function registration(data) {
  const number = text(object(data).vat_number);
  const country = text(data.country_code);
  requireValid(/^[A-Z]{2}[A-Z0-9]+$/.test(number));
  requireValid(country === number.slice(0, 2) || (country === 'LI' && number.startsWith('CH')));
  const output = {
    vat_number: number,
    country_code: country,
    valid: flag(data.valid),
    requested_at: timestamp(data.requested_at),
    company: null,
  };
  if (data.company !== null) {
    const { name, address } = object(data.company);
    requireValid(typeof name === 'string' && (address === null || typeof address === 'string'));
    output.company = { name, address };
  }
  if (Object.hasOwn(data, 'consultation_number'))
    output.consultation_number = text(data.consultation_number);
  return output;
}
function failure(error, number) {
  requireValid(object(error).vat_number === number && typeof error.message === 'string');
  return { code: text(error.code) };
}
function batch(data) {
  const batch_id = jobId(data.batch_id);
  const summary = object(data.summary);
  requireValid(Array.isArray(data.results) && data.results.length > 0 && data.results.length <= 1000);
  let failed = 0;
  const results = data.results.map((row) => {
    const success = Object.hasOwn(object(row), 'data');
    requireValid(success !== Object.hasOwn(row, 'error'));
    if (success) return { data: registration(row.data), meta: metadata(row.meta, true) };
    failed++;
    const vat_number = text(object(row.meta).vat_number);
    return { error: { ...failure(row.error, vat_number), vat_number }, meta: { vat_number } };
  });
  const total = results.length;
  const succeeded = total - failed;
  requireValid(summary.total === total && summary.failed === failed && summary.succeeded === succeeded);
  return { batch_id, results, summary: { total, succeeded, failed } };
}
function jobId(id) {
  requireValid(typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id));
  return id;
}
function signedFields(input) {
  requireValid(input && typeof input === 'object' && !Array.isArray(input));
  const groups = { avatcado: {}, vatly: {} };
  for (const [name, value] of Object.entries(input)) {
    const match = /^x-(avatcado|vatly)-(timestamp|signature|event|delivery-id)$/i.exec(name);
    if (!match) continue;
    const group = groups[match[1].toLowerCase()];
    const key = match[2].toLowerCase();
    const field = Array.isArray(value) && value.length === 1 ? value[0] : value;
    requireValid(
      !Object.hasOwn(group, key) &&
        typeof field === 'string' &&
        /^[!-~]+$/.test(field) &&
        !field.includes(','),
    );
    group[key] = field;
  }
  const fields = {};
  for (const group of Object.values(groups)) {
    requireValid(Boolean(group.timestamp) === Boolean(group.signature));
    for (const [key, value] of Object.entries(group)) {
      requireValid(!fields[key] || fields[key] === value);
      fields[key] = value;
    }
  }
  return fields;
}

function verifyEvent(raw, headers, secret, now = Math.floor(Date.now() / 1000)) {
  requireValid(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 16 * 1024 * 1024);
  requireValid(typeof secret === 'string' && secret.trim().length > 0);
  const fields = signedFields(headers);
  requireValid(
    /^[1-9]\d{0,11}$/.test(fields.timestamp) && /^sha256=[a-f0-9]{64}$/.test(fields.signature),
  );
  requireValid(Number.isSafeInteger(now) && Math.abs(now - Number(fields.timestamp)) <= 300);
  const expected = createHmac('sha256', secret)
    .update(fields.timestamp + '.')
    .update(raw)
    .digest();
  requireValid(timingSafeEqual(expected, Buffer.from(fields.signature.slice(7), 'hex')));
  let event;
  try {
    event = signedJson(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw new Error('Rejected webhook.');
  }
  requireValid(!fields.event || fields.event === event.event);
  requireValid(Object.hasOwn(event, 'error') === (event.event === 'validation.failed'));
  const output = { event: event.event, createdAt: timestamp(event.created_at) };
  const data = object(event.data);
  switch (event.event) {
    case 'test':
      return { ...output, eventKey: null, data: { message: text(data.message) } };
    case 'batch.completed': {
      const verified = batch(data);
      return { ...output, eventKey: 'batch:' + verified.batch_id, data: verified };
    }
    case 'validation.completed':
    case 'validation.failed': {
      const request_id = jobId(event.meta?.request_id);
      const eventKey = 'validation:' + request_id;
      if (event.event === 'validation.completed') {
        return {
          ...output,
          eventKey,
          data: registration(data),
          meta: { request_id, ...metadata(event.meta) },
        };
      }
      requireValid(!Object.hasOwn(data, 'valid'));
      const vat_number = text(data.vat_number);
      const failed = { vat_number };
      if (Object.hasOwn(data, 'requester_vat_number'))
        failed.requester_vat_number = text(data.requester_vat_number);
      return {
        ...output,
        eventKey,
        data: failed,
        meta: { request_id },
        error: failure(event.error, vat_number),
      };
    }
    default:
      throw new Error('Rejected webhook.');
  }
}
module.exports = { verifyEvent };
