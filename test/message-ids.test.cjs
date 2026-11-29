const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { apiRouter } = require('../src/routes/api');
const { simulatorRouter } = require('../src/routes/simulator');
const { RUNTIME_CONFIG } = require('../src/config');

test('same-millisecond sends produce distinct IDs on both message routes', async (t) => {
  const app = express();
  const deliveries = [];
  app.use(express.json(), apiRouter, simulatorRouter);
  app.post('/receiver', (req, res) => {
    deliveries.push(req.body.entry[0].changes[0].value.messages[0]);
    res.sendStatus(200);
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const originalTarget = RUNTIME_CONFIG.TARGET_WEBHOOK_URL;
  t.after(async () => {
    RUNTIME_CONFIG.TARGET_WEBHOOK_URL = originalTarget;
    await new Promise(resolve => server.close(resolve));
  });
  RUNTIME_CONFIG.TARGET_WEBHOOK_URL = base + '/receiver';
  t.mock.method(Date, 'now', () => 1700000000123);

  async function post(path, body) {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  const outbound = await Promise.all([1, 2].map(() =>
    post('/v19.0/test-phone/messages', { to: '10000000000' })));
  await Promise.all([1, 2].map(() =>
    post('/simulator/trigger', { type: 'text', message: 'hello' })));

  assert.equal(deliveries.length, 2);
  for (const message of deliveries) {
    assert.equal(message.timestamp, '1700000000');
    assert.match(message.id, /^wamid\.mock_/);
  }
  const outboundIds = outbound.map(result => result.messages[0].id);
  for (const id of outboundIds) assert.match(id, /^wamid\.hbgl_.*_mock$/);
  assert.equal(new Set([...outboundIds, ...deliveries.map(message => message.id)]).size, 4);
});
