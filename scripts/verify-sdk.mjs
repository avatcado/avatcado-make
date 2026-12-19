// Exercise the public SDK's serializers without an account or a network.
// The only transport is this in-memory fixture for a new, private app.
import { Make } from '@makehq/sdk';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import gateway from './consumer.cjs';

const connectionName = 'avatcado-example';
const appPath = '/sdk/apps/avatcado/1';
class OfflineMake extends Make {
  constructor() {
    super('synthetic', 'make.invalid', { retry: { maxRetries: 0 } });
    this.modules = new Set();
    this.bound = new Set();
    this.sections = new Map();
    this.icons = 0;
    this.connectionCount = 0;
  }
  async handleRequest(url, options) {
    const uri = new URL(url);
    assert.equal(uri.origin, 'https://make.invalid');
    const path = uri.pathname.slice('/api/v2'.length);
    const { method, headers, body } = options;
    const reply = (data) => Response.json(data);
    if (method === 'POST' && path === '/sdk/apps') {
      const app = JSON.parse(body);
      assert.equal(app.name, 'avatcado');
      assert.equal(app.private, true);
      assert.equal(app.audience, 'global');
      assert.match(app.theme, /^#[0-9a-f]{6}$/i);
      return reply({ app: { ...app, version: 1, public: false, approved: false } });
    }
    if (method === 'POST' && path === '/sdk/apps/avatcado/connections') {
      const spec = JSON.parse(body);
      assert.equal(spec.type, 'basic');
      this.connectionCount++;
      return reply({ appConnection: { ...spec, name: connectionName } });
    }
    if (method === 'POST' && path === appPath + '/modules') {
      const descriptor = JSON.parse(body);
      assert.ok([4, 9, 12].includes(descriptor.typeId));
      assert.ok(!this.modules.has(descriptor.name));
      this.modules.add(descriptor.name);
      return reply({ appModule: descriptor });
    }
    if (method === 'PATCH' && path.startsWith(appPath + '/modules/')) {
      const name = path.split('/').at(-1);
      assert.ok(this.modules.has(name));
      const input = JSON.parse(body);
      assert.deepEqual(input, { connection: connectionName });
      this.bound.add(name);
      return reply({ appModule: { name, ...input } });
    }
    if (method === 'PUT' && path === appPath + '/icon') {
      assert.equal(headers['Content-Type'], 'image/png');
      assert.ok(body.length < 500000);
      const bytes = Buffer.from(body);
      assert.equal(bytes.readUInt32BE(16), 512);
      assert.equal(bytes.readUInt32BE(20), 512);
      this.icons++;
      return reply({ changed: true });
    }
    assert.equal(method, 'PUT');
    assert.equal(headers['Content-Type'], 'application/jsonc');
    assert.ok(!this.sections.has(path));
    this.sections.set(path, JSON.parse(body));
    return reply({ changed: true });
  }
}

export async function verifyDefinition(root) {
  const make = new OfflineMake();
  const local = gateway.load(root);
  const { apps, connections, modules } = make.sdk;
  const { name, version } = await apps.create(local.descriptor);
  const connection = await connections.create(name, local.connection.descriptor);
  const section = (dir, part) => readFileSync(resolve(root, dir, part + '.iml.json'), 'utf8');
  for (const part of ['parameters', 'api']) {
    await connections.setSection(connection.name, part, section('connection', part));
    assert.deepEqual(
      make.sections.get('/sdk/apps/connections/' + connection.name + '/' + part),
      local.connection[part],
    );
  }
  await apps.setSection(name, version, 'base', section('.', 'base'));
  await apps.setIcon(name, version, readFileSync(resolve(root, 'icon.png')));
  for (const [id, module] of local.modules) {
    const created = await modules.create(name, version, module.descriptor);
    assert.equal(created.name, id);
    await modules.update(name, version, id, { connection: connection.name });
    const dir = 'modules/' + id;
    for (const part of ['parameters', 'expect', 'api', 'interface', 'samples']) {
      const input = section(dir, part);
      await modules.setSection(name, version, id, part, input);
      assert.deepEqual(make.sections.get(appPath + '/' + dir + '/' + part), JSON.parse(input));
    }
  }
  await apps.setSection(name, version, 'groups', section('.', 'groups'));
  assert.deepEqual(make.sections.get(appPath + '/groups'), local.groups);
  assert.deepEqual(make.sections.get(appPath + '/base'), local.base);
  assert.deepEqual(make.modules, make.bound);
  assert.equal(make.sections.size, 79);
  return {
    modules: make.modules.size,
    sections: make.sections.size,
    connectionCount: make.connectionCount,
    icons: make.icons,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(
    'Offline Make SDK check',
    await verifyDefinition(resolve(process.env.AVATCADO_TEST_APP || 'dist')),
  );
}
