// Validate app communications against a locally saved copy of the public
// Make SDK Apps OpenAPI reference. No credentials or remote requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv from 'ajv';
import gateway from './consumer.cjs';

const file = process.argv[2];
assert.ok(file, 'Pass the local SDK Apps reference in Markdown format.');
const reference = readFileSync(file, 'utf8');
const schemas = reference
  .split(/\r?\n/)
  .filter((line) => line.startsWith('{"openapi":'))
  .map(
    (line) =>
      JSON.parse(line).paths?.['/sdk/apps/{SDK_appName}/{SDK_appVersion}/base']?.post?.requestBody
        ?.content?.['application/json']?.schema,
  )
  .filter(Boolean);
assert.equal(schemas.length, 1, 'Missing or ambiguous Make request schema');
const validate = new Ajv({ strict: false, validateFormats: false }).compile(schemas[0]);
const app = gateway.load(resolve(process.env.AVATCADO_TEST_APP || 'dist'));
const requests = [
  app.base,
  app.connection.api,
  ...[...app.modules.values()].map((module) => module.api),
];
assert.equal(requests.length, 17);
for (const request of requests) assert.ok(validate(request), JSON.stringify(validate.errors));
console.log('Verified all 17 communication definitions against the Make request schema.');
