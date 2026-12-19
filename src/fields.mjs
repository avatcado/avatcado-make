export function input(name, label, type = 'text', options = {}) {
  return { name, label, type, ...options };
}

const mandatory = { required: true };
const optional = { advanced: true };
const uuid = { pattern: '^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$' };
export const requestId = input('requestId', 'Request ID', 'text', {
  ...optional,
  validate: { pattern: '^[A-Za-z0-9._:-]{1,128}$' },
  help: 'Use an opaque correlation value. Reusing an ID does not prevent duplicate work.',
});
export const cache = input('cache', 'Allow cached results', 'boolean', {
  ...optional,
  help: 'Leave empty for the service default. Choose No to bypass the cache.',
});
const requester = input('requesterVatNumber', 'Requester VAT number', 'text', {
  ...optional,
  help: 'A consultation normally requests a fresh check. Set cache and fallback explicitly to override it.',
});
const fallback = input('fallback', 'Allow fallback', 'boolean', {
  ...optional,
  help: 'Allow a national register fallback when available on your plan.',
});
export const limit = (value, max) =>
  input('limit', 'Limit', 'uinteger', {
    ...mandatory,
    default: value,
    validate: { min: 1, max },
    help: 'Maximum number of output bundles in one run.',
  });

export function vatFields({ batch, queued }) {
  const max = queued ? 1000 : 50;
  const number = batch
    ? input('vatNumbers', 'VAT or GST numbers', 'array', {
        ...mandatory,
        editable: true,
        mode: 'edit',
        spec: { type: 'text', label: 'VAT or GST number', required: true },
        validate: { minItems: 1, maxItems: max },
        help:
          'Map an ordered array of up to ' +
          max +
          ' values with country prefixes.' +
          (queued ? ' Requires an enabled receiver on an eligible live account.' : ''),
      })
    : input('vatNumber', 'VAT or GST number', 'text', {
        ...mandatory,
        help:
          'Include the country prefix, for example DE111111111.' +
          (queued ? ' Requires an enabled receiver on an eligible live account.' : ''),
      });
  return [number, ...(batch && !queued ? [limit(50, 50)] : []), requester, cache, fallback];
}

export const receiver = input('url', 'Webhook URL', 'text', {
  ...mandatory,
  validate: { pattern: '^https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?(?:[/?][^#\\s\\\\]*)?$' },
  help: 'Use a trusted HTTPS receiver. This replaces the single endpoint for the whole account.',
});
export const deliveryId = input('deliveryId', 'Delivery ID', 'text', {
  ...mandatory,
  validate: uuid,
  help: 'Use the ID from List webhook deliveries.',
});
export const deliveryFilters = [
  input('status', 'Status', 'select', {
    options: [
      { label: 'Failed', value: 'failed' },
      { label: 'Successful', value: 'success' },
    ],
    help: 'Leave empty for all delivery attempts.',
  }),
  limit(10, 1000),
  input('pageSize', 'Page size', 'uinteger', {
    ...optional,
    validate: { min: 1, max: 50 },
    help: 'Number requested per page. Leave empty for the API default.',
  }),
  input('cursor', 'Starting cursor', 'text', {
    ...optional,
    validate: uuid,
    help: 'Start after this delivery ID. Further pages follow automatically.',
  }),
];

export const universal = [
  input('url', 'URL', 'text', {
    ...mandatory,
    validate: {
      pattern: '^/v1/(?:validate(?:/batch|/async(?:/batch)?)?|rates(?:/[a-zA-Z]{2})?|eori/validate)$',
    },
    help: 'Enter a path relative to https://api.avatcado.com, for example /v1/rates/NL. Use the dedicated modules for webhook operations.',
  }),
  input('method', 'Method', 'select', {
    ...mandatory,
    default: 'GET',
    options: ['GET', 'POST'].map((value) => ({ value, label: value })),
  }),
  input('query', 'Query string', 'array', {
    spec: [
      input('key', 'Key', 'text', { ...mandatory, validate: { pattern: '^[a-z][a-z0-9_]*$' } }),
      input('value', 'Value', 'text', mandatory),
    ],
    help: 'Add one entry per query field, for example vat_number.',
  }),
  input('body', 'Body', 'text', {
    multiline: true,
    help: 'Provide JSON for a POST request. Leave this empty for a GET request.',
  }),
];

export const field = (name, label, type = 'text', spec) =>
  input(name, label, type, spec ? { spec } : {});
export const num = (name, label) => field(name, label, 'number');
export const flag = (name, label) => field(name, label, 'boolean');
export const date = (name, label) => field(name, label, 'date');
export const outcome = field('outcome', 'Outcome');
export const correlation = field('request_id', 'Request ID');
export const company = field('company', 'Company', 'collection', [
  field('name', 'Name'),
  field('address', 'Address'),
]);
export const country = field('country_code', 'Country code');
export const registration = [
  flag('valid', 'Valid'),
  flag('simulated', 'Simulated result'),
  country,
  company,
  date('requested_at', 'Requested at'),
  field('source', 'Registry'),
  field('source_status', 'Registry status'),
  flag('cached', 'Cached'),
  flag('stale', 'Stale'),
  date('cached_at', 'Cached at'),
];
export const vat = field('vat_number', 'VAT or GST number');
export const consultation = field('consultation_number', 'Consultation number');
export const rates = [
  country,
  field('country_name', 'Country'),
  field('currency', 'Currency'),
  num('standard_rate', 'Standard rate'),
  field('other_rates', 'Other rates', 'array', [field('type', 'Type'), num('rate', 'Rate')]),
  date('updated_at', 'Updated at'),
];
export const host = field('receiver_host', 'Receiver host');
export const created = date('created_at', 'Created at');
export const delivery = [
  field('id', 'Delivery ID'),
  field('event_type', 'Event type'),
  host,
  flag('success', 'Successful'),
  num('attempt_number', 'Attempt number'),
  num('response_status', 'Response status'),
  num('duration_ms', 'Duration in milliseconds'),
  created,
];
export const result = [
  outcome,
  flag('success', 'Successful'),
  num('status_code', 'Receiver status'),
  num('duration_ms', 'Duration in milliseconds'),
];
