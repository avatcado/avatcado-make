// An optional end-to-end HTTP rehearsal for the standalone package consumer.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { writeFileSync, rmSync } from 'node:fs';

export async function verifyLoopback(installed, fixture) {
  const contract = resolve(installed, 'contract.json');
  writeFileSync(contract, JSON.stringify(fixture), { flag: 'wx' });
  const pending = new Map();
  const seen = new Set();
  let callbacksRead = false;
  let failed = false;
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.headers.host, '127.0.0.1:' + server.address().port);
      assert.equal(req.headers.authorization, 'Bearer avat_test_sdk_fixture');
      if (req.url === '/__sdk/callbacks') {
        assert.equal(req.method, 'GET');
        assert.equal(callbacksRead, false);
        assert.equal(seen.size, 53);
        callbacksRead = true;
        res
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify(fixture.cases.flatMap((item) => item.callbacks ?? [])));
        return;
      }
      const item = fixture.cases.find(
        (item) => item.request.headers['x-request-id'] === req.headers['x-request-id'],
      );
      assert.ok(item);
      assert.equal(seen.has(item.id), false);
      assert.equal(req.method, item.request.method);
      assert.equal(req.url, item.request.path);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks).toString('utf8');
      assert.deepEqual(raw ? JSON.parse(raw) : undefined, item.request.body);
      seen.add(item.id);
      pending.set(item, res);
      // Hold each response until every expected request arrives.
      if (seen.size === 53)
        for (const [sample, reply] of pending) {
          reply
            .writeHead(sample.response.status, sample.response.headers)
            .end(JSON.stringify(sample.response.body));
        }
    } catch {
      failed = true;
      res.writeHead(403).end();
      for (const reply of pending.values()) if (!reply.headersSent) reply.writeHead(403).end();
    }
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const consumer = spawn(process.execPath, [resolve(import.meta.dirname, 'consumer.cjs')], {
      cwd: installed,
      stdio: 'ignore',
      timeout: 30000,
      env: { AVATCADO_BASE_URL: 'http://127.0.0.1:' + server.address().port },
    });
    const [status] = await once(consumer, 'close');
    assert.equal(status, 0, 'The installed consumer failed');
    assert.equal(failed, false);
    assert.equal(seen.size, 53);
    assert.equal(callbacksRead, true);
    console.log('Verified 53 concurrent requests and five callbacks through a local HTTP server.');
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(contract, { force: true });
  }
}
