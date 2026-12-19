import { requestId, correlation, field } from './fields.mjs';

export const origin = 'https://api.avatcado.com';
export const descriptor = {
  name: 'avatcado',
  label: 'Avatcado',
  private: true,
  audience: 'global',
  language: 'en',
  theme: '#2F6440',
  description: 'Validate VAT, GST and EORI numbers, look up VAT rates and manage webhook deliveries.',
};

const log = {
  sanitize: [
    'request.headers.authorization',
    'request.headers.x-request-id',
    'request.url',
    'request.qs',
    'request.body',
    'response.body',
    'response.headers.x-request-id',
  ],
};
const headers = { authorization: 'Bearer {{connection.apiKey}}', accept: 'application/json' };
export const safeRequest = { followRedirects: false, followAllRedirects: false };
const failure = (detail, type = 'RuntimeError') => ({ type, message: '[{{statusCode}}] ' + detail });
export function errorPolicy(read) {
  const unavailable = read
    ? failure(
        'The registry is unavailable. Defer the lookup and keep the result undecided.',
        'ConnectionError',
      )
    : failure('The service is unavailable. Check whether the operation completed before resubmitting.');
  return {
    ...failure('Avatcado could not confirm the operation. Check its status before retrying.'),
    400: failure(
      "{{if(body.error.code == 'webhook_not_configured', 'Enable the account webhook before submitting work.', 'Check the request settings.')}}",
    ),
    401: failure('Check your Avatcado API key and recreate the connection if necessary.'),
    403: failure(
      "{{if(body.error.code == 'tier_insufficient', 'Check the account plan for this operation.', 'Check key permissions and test mode restrictions.')}}",
    ),
    404: failure('Avatcado could not find this resource for the connected account.'),
    422: failure('Check the number format, including its country prefix.'),
    // Make requires a fixed error type per status. A monthly allowance
    // shares 429 with short bursts, so never schedule automatic retries.
    429: failure(
      "{{if(body.error.code == 'burst_limit_exceeded', 'Short-term limit reached. Slow down requests.', 'Check your remaining allowance before trying again.')}}",
    ),
    500: unavailable,
    502: unavailable,
    503: unavailable,
    504: unavailable,
  };
}

export const base = { baseUrl: origin, headers, log, response: { error: errorPolicy(false) } };
export const connection = {
  descriptor: { type: 'basic', label: 'Avatcado' },
  parameters: [
    {
      name: 'apiKey',
      label: 'API key',
      type: 'password',
      required: true,
      editable: true,
      help: 'Copy a key from [API keys](https://www.avatcado.com/dashboard/keys). Use a test key for synthetic results.',
    },
  ],
  api: {
    url: origin + '/v1/rates',
    method: 'GET',
    headers: { ...headers, authorization: 'Bearer {{parameters.apiKey}}' },
    log,
    ...safeRequest,
    response: {
      valid: {
        condition:
          '{{statusCode == 200 && body.meta.request_id && body.meta.count == length(body.data)}}',
        message: '[{{statusCode}}] Could not verify Avatcado access.',
      },
      error: errorPolicy(true),
    },
  },
};

export function moduleSpec({
  name,
  label,
  description,
  typeId = 4,
  method = 'GET',
  url,
  fields = [],
  query,
  body,
  validate = 'true',
  status = 200,
  output,
  interface: columns,
  iterate,
  pagination,
  universal = false,
}) {
  const statusCheck = universal ? '(statusCode == 200 || statusCode == 202)' : 'statusCode == ' + status;
  const api = {
    url,
    method,
    ...safeRequest,
    ...(query ? { qs: query } : {}),
    ...(body ? { body, type: universal ? 'text' : 'json' } : {}),
    headers: {
      'x-request-id': '{{parameters.requestId}}',
      ...(universal ? { 'content-type': 'application/json' } : {}),
    },
    response: {
      valid: {
        condition:
          '{{' + statusCheck + ' && !body.error && body.meta.request_id && (' + validate + ')}}',
        message: '[{{statusCode}}] Unexpected Avatcado response. Confirm the result before continuing.',
        type: 'RuntimeError',
      },
      error: errorPolicy(method === 'GET'),
      ...(iterate ? { iterate, limit: '{{parameters.limit}}' } : {}),
      output: {
        ...output,
        request_id: '{{body.meta.request_id}}',
        remaining: "{{get(headers, 'x-ratelimit-remaining')}}",
      },
    },
    ...(pagination ? { pagination } : {}),
  };
  return {
    descriptor: { name, label, description, typeId, moduleInitMode: 'blank' },
    api,
    parameters: [],
    expect: [...fields, requestId],
    interface: [...columns, correlation, field('remaining', 'Remaining allowance')],
  };
}
