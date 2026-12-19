import { moduleSpec, origin } from './common.mjs';
import * as f from './fields.mjs';

const iml = (expression) => '{{' + expression + '}}';
const columns = (path, ...names) =>
  Object.fromEntries(names.map((name) => [name, iml(path + '.' + name)]));
const date = (path) =>
  iml('if(' + path + ', parseDate(' + path + ", 'YYYY-MM-DDTHH:mm:ss.SSSZ'), null)");
const boolean = (path) => '(' + path + ' == true || ' + path + ' == false)';

// Keep the request intact. Compare the returned identifier with its canonical
// spelling, including the registry aliases accepted by the API.
function matchesNumber(eori = false) {
  const field = eori ? 'eoriNumber' : 'vatNumber';
  const compact = `replace(upper(ifempty(parameters.${field}, '')), '/[ .-]/g', '')`;
  if (eori) return `body.data.eori_number == replace(${compact}, '/^EL(?=[0-9])/', 'GR')`;
  const base = `replace(${compact}, '/(MWST|TVA|IVA|MVA)$/', '')`;
  const swiss = `replace(${base}, '/^(CHE|LI)(?=[0-9])/', 'CH')`;
  return `body.data.vat_number == replace(${swiss}, '/^ABN(?=[0-9])/', 'AU')`;
}

function matchesCountry(path, eori) {
  const country = path + '.data.country_code';
  const number = path + (eori ? '.data.eori_number' : '.data.vat_number');
  const prefix = `get(split(${number}, ${country}), 1) == ''`;
  const swiss = eori ? '' : ` || (${country} == 'LI' && get(split(${number}, 'CH'), 1) == '')`;
  return `length(${country}) == 2 && length(${number}) > 2 && (${prefix}${swiss})`;
}

function registrationValid(eori = false) {
  return [
    boolean('body.data.valid'),
    'body.data.requested_at && body.meta.source_status',
    boolean('body.meta.stale'),
    matchesNumber(eori),
    matchesCountry('body', eori),
  ].join(' && ');
}

function decision(path, eori) {
  const data = path + '.data';
  const meta = path + '.meta';
  const source = meta + '.source';
  const country = data + '.country_code';
  const eu =
    'AT BE BG CY CZ DE DK EE ES FI FR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK XI ' +
    (eori ? 'GR' : 'EL');
  const registries = [
    `(contains(split('${eu}', ' '), ${country}) && ${source} == '${eori ? 'ec_eos' : 'vies'}')`,
    `(${country} == 'GB' && ${source} == 'hmrc')`,
  ];
  if (!eori)
    registries.push(
      `((${country} == 'CH' || ${country} == 'LI') && ${source} == 'bfs')`,
      `(${country} == 'NO' && ${source} == 'brreg')`,
      `(${country} == 'AU' && ${source} == 'abr')`,
    );
  const trusted = `((body.meta.mode == 'test' && ${source} == 'test') || (!body.meta.mode && (${registries.join(' || ')})))`;
  const live = `(${meta}.source_status == 'live' && ${meta}.cached == false && !${meta}.cached_at)`;
  const cached = `(${meta}.source_status == 'cached' && ${meta}.cached == true && ${meta}.cached_at)`;
  const conditions = [trusted, `${meta}.stale == false`, `(${live} || ${cached})`];
  if (path === 'item')
    conditions.push(
      'item.data.requested_at',
      matchesCountry(path, false),
      'contains(parameters.vatNumbers, item.data.vat_number)',
    );
  const outcome = `if(${conditions.join(' && ')}, if(${data}.valid, 'valid', 'invalid'), 'review')`;
  return iml(`if(${path}.error || !${boolean(data + '.valid')}, 'error', ${outcome})`);
}
function registration(path, eori = false) {
  return {
    outcome: decision(path, eori),
    simulated: iml(`body.meta.mode == 'test' || ${path}.meta.source == 'test'`),
    ...columns(path + '.data', 'valid', 'country_code'),
    company: iml(`if(${path}.data.company, pick(${path}.data.company, 'name', 'address'), null)`),
    ...columns(path + '.meta', 'source', 'source_status', 'cached', 'stale'),
    requested_at: date(path + '.data.requested_at'),
    cached_at: date(path + '.meta.cached_at'),
  };
}

const vatFields = {
  requester_vat_number: '{{parameters.requesterVatNumber}}',
  cache: '{{parameters.cache}}',
  fallback: '{{parameters.fallback}}',
};
const single = { vat_number: '{{parameters.vatNumber}}', ...vatFields };
const batch = { vat_numbers: '{{parameters.vatNumbers}}', ...vatFields };
const lookup = [
  moduleSpec({
    name: 'validateVatNumber',
    label: 'Validate a VAT or GST number',
    description: 'Checks a registration and identifies answers that need review.',
    url: '/v1/validate',
    fields: f.vatFields({}),
    query: single,
    validate: registrationValid(),
    output: { ...registration('body'), ...columns('body.data', 'vat_number', 'consultation_number') },
    interface: [f.outcome, f.vat, ...f.registration, f.consultation],
  }),
  moduleSpec({
    name: 'validateEoriNumber',
    label: 'Validate an EORI number',
    description: 'Checks a customs registration in the EU or the UK.',
    url: '/v1/eori/validate',
    fields: [
      f.input('eoriNumber', 'EORI number', 'text', {
        required: true,
        help: 'Include the country prefix, for example NL111111111.',
      }),
      f.cache,
    ],
    query: { eori_number: '{{parameters.eoriNumber}}', cache: '{{parameters.cache}}' },
    validate: registrationValid(true),
    output: { ...registration('body', true), ...columns('body.data', 'eori_number') },
    interface: [f.outcome, f.field('eori_number', 'EORI number'), ...f.registration],
  }),
  moduleSpec({
    name: 'batchValidateVatNumbers',
    label: 'Bulk validate VAT or GST numbers (advanced)',
    typeId: 9,
    description: 'Returns one result for each submitted number, including individual failures.',
    url: '/v1/validate/batch',
    method: 'POST',
    fields: f.vatFields({ batch: true }),
    body: batch,
    validate: [
      'body.data.summary.total > 0',
      'body.data.summary.total == length(parameters.vatNumbers)',
      'body.data.summary.total == length(body.data.results)',
      'body.data.summary.total == body.data.summary.succeeded + body.data.summary.failed',
      '(body.data.summary.succeeded > 0 || body.data.summary.succeeded == 0)',
      '(body.data.summary.failed > 0 || body.data.summary.failed == 0)',
    ].join(' && '),
    iterate: '{{body.data.results}}',
    output: {
      ...registration('item'),
      vat_number:
        '{{ifempty(item.data.vat_number, ifempty(item.error.vat_number, item.meta.vat_number))}}',
      consultation_number: '{{item.data.consultation_number}}',
      code: '{{item.error.code}}',
      ...columns('body.data.summary', 'total', 'succeeded', 'failed'),
    },
    interface: [
      f.outcome,
      f.vat,
      ...f.registration,
      f.consultation,
      f.field('code', 'Error code'),
      f.num('total', 'Batch size'),
      f.num('succeeded', 'Completed checks'),
      f.num('failed', 'Failed checks'),
    ],
  }),
  moduleSpec({
    name: 'asyncValidateVatNumber',
    label: 'Submit a VAT or GST number',
    description: 'Queues a single check for delivery to the account webhook.',
    url: '/v1/validate/async',
    method: 'POST',
    fields: f.vatFields({ queued: true }),
    body: single,
    status: 202,
    validate:
      "body.data.status == 'pending' && body.data.request_id && body.data.vat_number && " +
      matchesNumber(),
    output: {
      outcome: 'accepted',
      ...columns('body.data', 'vat_number', 'status'),
      job_id: '{{body.data.request_id}}',
    },
    interface: [f.outcome, f.vat, f.field('status', 'Job status'), f.field('job_id', 'Job ID')],
  }),
  moduleSpec({
    name: 'asyncBatchValidateVatNumbers',
    label: 'Bulk submit VAT or GST numbers (advanced)',
    description: 'Queues a batch and returns its ID, accepted count and rejected numbers.',
    url: '/v1/validate/async/batch',
    method: 'POST',
    fields: f.vatFields({ batch: true, queued: true }),
    body: batch,
    status: 202,
    validate:
      "body.data.total > 0 && body.data.total == length(parameters.vatNumbers) && body.data.total == body.data.accepted + length(body.data.rejected) && ((body.data.accepted > 0 && body.data.status == 'pending' && body.data.batch_id) || (body.data.accepted == 0 && body.data.status == 'completed' && body.data.batch_id == null))",
    output: {
      outcome:
        "{{if(body.data.accepted == 0, 'rejected', if(length(body.data.rejected) > 0, 'partial', 'accepted'))}}",
      ...columns('body.data', 'batch_id', 'status', 'total', 'accepted'),
      rejected_numbers: "{{map(body.data.rejected, 'vat_number')}}",
      rejected_codes: "{{map(body.data.rejected, 'error.code')}}",
    },
    interface: [
      f.outcome,
      f.field('batch_id', 'Batch ID'),
      f.field('status', 'Job status'),
      f.num('total', 'Batch size'),
      f.num('accepted', 'Accepted checks'),
      f.field('rejected_numbers', 'Rejected numbers', 'array', { type: 'text' }),
      f.field('rejected_codes', 'Rejection codes in the same order', 'array', { type: 'text' }),
    ],
  }),
];

const rates = [
  moduleSpec({
    name: 'getVatRateByCountry',
    label: 'Get VAT rates for a country',
    description: 'Returns standard and other VAT rates for a two-letter country code.',
    url: '/v1/rates/{{upper(parameters.countryCode)}}',
    fields: [
      f.input('countryCode', 'Country code', 'text', {
        required: true,
        validate: { pattern: '^[a-zA-Z]{2}$' },
        help: 'Use two letters, for example NL.',
      }),
    ],
    validate: 'body.data.country_code == upper(parameters.countryCode) && body.data.updated_at',
    output: {
      ...columns(
        'body.data',
        'country_code',
        'country_name',
        'currency',
        'standard_rate',
        'other_rates',
      ),
      updated_at: date('body.data.updated_at'),
    },
    interface: f.rates,
  }),
  moduleSpec({
    name: 'listVatRates',
    label: 'List VAT rates',
    typeId: 9,
    description: 'Returns a list of VAT rate schedules, one per country.',
    url: '/v1/rates',
    fields: [f.limit(50, 250)],
    validate: 'body.meta.count == length(body.data)',
    iterate: '{{body.data}}',
    output: {
      ...columns('item', 'country_code', 'country_name', 'currency', 'standard_rate', 'other_rates'),
      updated_at: date('item.updated_at'),
    },
    interface: f.rates,
  }),
];

function host(path) {
  const authority = 'get(split(' + path + ".url, '/'), 3)";
  const withoutQuery = 'get(split(' + authority + ", '?'), 1)";
  const withoutFragment = 'get(split(' + withoutQuery + ", '#'), 1)";
  return iml('last(split(' + withoutFragment + ", '@'))");
}
const config = {
  validate: 'body.data.url && body.data.created_at && ' + boolean('body.data.enabled'),
  output: {
    receiver_host: host('body.data'),
    enabled: '{{body.data.enabled}}',
    created_at: date('body.data.created_at'),
  },
  interface: [f.host, f.flag('enabled', 'Enabled'), f.created],
};
const deliveryResult = {
  validate: boolean('body.data.success'),
  output: {
    outcome: "{{if(body.data.success, 'delivered', 'delivery_failed')}}",
    ...columns('body.data', 'success', 'status_code', 'duration_ms'),
  },
  interface: f.result,
};
const hooks = [
  moduleSpec({
    ...config,
    name: 'getWebhookConfig',
    label: 'Get a webhook',
    description: 'Returns the configured receiver host and delivery setting.',
    url: '/v1/webhooks/config',
  }),
  moduleSpec({
    ...config,
    name: 'putWebhookConfig',
    label: 'Create or update a webhook',
    description: 'Replaces the only webhook receiver for this account.',
    url: '/v1/webhooks/config',
    method: 'PUT',
    fields: [
      f.receiver,
      f.input('enabled', 'Enabled', 'boolean', { help: 'Leave empty to enable deliveries.' }),
    ],
    body: { url: '{{parameters.url}}', enabled: '{{parameters.enabled}}' },
  }),
  moduleSpec({
    name: 'deleteWebhookConfig',
    label: 'Delete a webhook',
    description: 'Removes the webhook configuration for the whole account.',
    url: '/v1/webhooks/config',
    method: 'DELETE',
    validate: 'body.data.deleted == true',
    output: { deleted: '{{body.data.deleted}}' },
    interface: [f.flag('deleted', 'Deleted')],
  }),
  moduleSpec({
    ...deliveryResult,
    name: 'testWebhook',
    label: 'Send a webhook test',
    description: 'Sends a test event to the configured receiver and checks its response.',
    url: '/v1/webhooks/test',
    method: 'POST',
  }),
];

const details = (path) => ({
  ...columns(path, 'id', 'event_type', 'success', 'attempt_number', 'response_status', 'duration_ms'),
  receiver_host: host(path),
  created_at: date(path + '.created_at'),
});
const deliveries = [
  moduleSpec({
    name: 'listWebhookDeliveries',
    label: 'List webhook deliveries',
    typeId: 9,
    description: 'Returns a list of delivery attempts filtered by status.',
    url: '/v1/webhooks/deliveries',
    fields: f.deliveryFilters,
    query: {
      limit: '{{parameters.pageSize}}',
      cursor: '{{parameters.cursor}}',
      status: '{{parameters.status}}',
    },
    validate: boolean('body.data.has_more') + ' && (!body.data.has_more || body.data.deliveries[-1].id)',
    iterate: '{{body.data.deliveries}}',
    output: details('item'),
    interface: f.delivery,
    pagination: {
      condition: '{{body.data.has_more && body.data.deliveries[-1].id}}',
      qs: { cursor: '{{body.data.deliveries[-1].id}}' },
    },
  }),
  moduleSpec({
    name: 'getWebhookDelivery',
    label: 'Get a webhook delivery',
    description: 'Returns one delivery attempt with its receiver host and status.',
    url: '/v1/webhooks/deliveries/{{parameters.deliveryId}}',
    fields: [f.deliveryId],
    validate:
      "body.data.id && upper(ifempty(body.data.id, '')) == upper(parameters.deliveryId) && body.data.url && " +
      boolean('body.data.success'),
    output: details('body.data'),
    interface: f.delivery,
  }),
  moduleSpec({
    ...deliveryResult,
    name: 'replayWebhookDelivery',
    label: 'Replay a webhook delivery',
    description: 'Resends a stored event to the current account receiver.',
    url: '/v1/webhooks/deliveries/{{parameters.deliveryId}}/replay',
    fields: [f.deliveryId],
    method: 'POST',
  }),
];

const universal = moduleSpec({
  name: 'makeApiCall',
  label: 'Make an API call',
  typeId: 12,
  description: 'Sends a custom API call to Avatcado for validation or rates.',
  universal: true,
  url: origin + '/{{parameters.url}}',
  method: '{{parameters.method}}',
  fields: f.universal,
  query: { '{{...}}': "{{toCollection(parameters.query, 'key', 'value')}}" },
  body: '{{parameters.body}}',
  validate:
    'body.data && !body.data.signing_secret && !body.data.request_headers && !body.data.request_payload && !body.data.response_body && !body.data.deliveries && !body.data.url',
  output: {
    statusCode: '{{statusCode}}',
    body: {
      data: '{{body.data}}',
      meta: "{{pick(body.meta, 'request_id', 'mode', 'source', 'source_status', 'cached', 'stale', 'cached_at')}}",
    },
  },
  interface: [f.num('statusCode', 'Status code'), f.field('body', 'Response body', 'collection')],
});
const groups = [
  ['Registrations', lookup],
  ['VAT rates', rates],
  ['Account webhook', hooks],
  ['Delivery history', deliveries],
  ['Other', [universal]],
];
export const modules = groups.flatMap(([, items]) => items);
export const menu = groups.map(([label, items]) => ({
  label,
  modules: items.map((item) => item.descriptor.name),
}));
