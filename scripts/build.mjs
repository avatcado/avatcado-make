import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  writeFileSync,
  rmSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { descriptor, connection, base } from '../src/common.mjs';
import { modules, menu } from '../src/modules.mjs';
import gateway from './consumer.cjs';

const root = resolve(import.meta.dirname, '..');
const temp = mkdtempSync(resolve(root, '.compile-'));
const write = (name, body) => {
  const dest = resolve(temp, name);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(body, null, 2) + '\n');
};
try {
  write('app.json', descriptor);
  write('groups.iml.json', menu);
  write('base.iml.json', base);
  write('connection/connection.json', connection.descriptor);
  write('connection/parameters.iml.json', connection.parameters);
  write('connection/api.iml.json', connection.api);
  for (const { descriptor, ...sections } of modules) {
    const folder = 'modules/' + descriptor.name + '/';
    write(folder + 'module.json', descriptor);
    for (const [name, body] of Object.entries(sections)) write(folder + name + '.iml.json', body);
  }
  const app = gateway.load(temp);
  const fixture = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/contract-v1.json'), 'utf8'));
  for (const name of app.modules.keys()) {
    const universal = name === 'makeApiCall';
    const sample = fixture.cases.find(
      (item) => (universal ? item.id === 'rate' : item.operation === name) && item.response.status < 300,
    );
    const fields = universal ? { url: '/v1/rates/NL', method: 'GET' } : gateway.parameters(sample);
    const { bundles } = gateway.respond(app, name, fields, sample.response);
    write('modules/' + name + '/samples.iml.json', bundles[0]);
  }
  const logo = new Resvg(readFileSync(resolve(root, 'assets/avatcado.svg')), {
    fitTo: { mode: 'width', value: 512 },
  });
  writeFileSync(resolve(temp, 'icon.png'), logo.render().asPng());
  mkdirSync(resolve(temp, 'scenarios'));
  for (const file of readdirSync(resolve(root, 'scenarios')).filter((name) => name.endsWith('.json'))) {
    copyFileSync(resolve(root, 'scenarios', file), resolve(temp, 'scenarios', file));
  }
  mkdirSync(resolve(temp, 'receiver'));
  copyFileSync(resolve(root, 'receiver/verify.cjs'), resolve(temp, 'receiver/verify.cjs'));
  mkdirSync(resolve(temp, 'docs'));
  for (const file of [
    'LICENSE',
    'README.md',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'docs/installation.md',
    'docs/scenarios.md',
    'docs/webhooks.md',
  ]) {
    copyFileSync(resolve(root, file), resolve(temp, file));
  }
  rmSync(resolve(root, 'dist'), { recursive: true, force: true });
  renameSync(temp, resolve(root, 'dist'));
  console.log('Built Avatcado with ' + modules.length + ' Make modules.');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
