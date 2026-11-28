import assert from 'node:assert/strict';
import { once } from 'node:events';
import { verify } from 'node:crypto';
import test from 'node:test';
import { createPartner, source } from '../tools/local-partner.mjs';

const tables = source.tables;
test('联调资料编号和来源可读', async () => {
  const server = createPartner();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const index = await (await fetch(base)).json();
    assert.equal(index.name, source.title);
    for (const key of source.entryTables) {
      const response = await fetch(base + '/data/' + key);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.deepEqual(body.rows, tables[key]);
      assert(body.rows.length > 0);
      assert.equal(new Set(body.rows.map(r => r.id)).size, body.rows.length);
    }
    assert.equal((await fetch(base + '/data/missing')).status, 404);
  } finally {
    server.close();
  }
});

test('记录是否接件独立于客户端能否收到回执', async () => {
  const server = createPartner();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const url = base + '/' + source.outlet;
    const payload = Buffer.from('合成报文的原字节');
    const body = source.outlet === 'signatures'
      ? { keyRef: tables.attestationKeys[0].id, payload: payload.toString('base64url') } : { notice: '合成接件' };
    const send = (name, mode, data = body) => fetch(url + '/' + name, {
      method: 'POST', headers: { 'x-local-delivery': mode, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    await assert.rejects(send('demo-before', 'lost-before'));
    assert.equal((await fetch(url + '/demo-before')).status, 404);
    await assert.rejects(send('demo-after', 'lost-after'));
    const saved = await (await fetch(url + '/demo-after')).json();
    assert.deepEqual(await (await send('demo-after', 'normal')).json(), saved);
    assert.equal((await send('demo-after', 'normal', { ...body, changed: true })).status, 409);
    if (source.outlet === 'signatures') {
      const keys = await (await fetch(base + '/keys')).json();
      const { publicKey } = keys.find(k => k.keyRef === saved.keyRef);
      assert(verify(null, payload, publicKey, Buffer.from(saved.signature, 'base64url')));
    }
  } finally {
    server.close();
  }
});

test('资料关系 workload', () => { const [oldAttempt, successor] = tables.attempts; assert.equal(oldAttempt.subject, successor.subject); assert.notEqual(oldAttempt.issuer, successor.issuer); assert(tables.reads.some(r => r.attempt === oldAttempt.id && r.category === "restricted")); });

test('资料关系 usage', () => { assert.equal(tables.partitionCatalog[0].fields.splitTime, "restricted"); assert(tables.buildNotices[0].effective < tables.buildNotices[0].received); });

import { importJWK, jwtVerify, calculateJwkThumbprint } from 'jose';
import { issuerExchange } from '../tools/generated-issuer.mjs';
test('机房签章和运行实例持有证明各由对应密钥验证', async () => {
  const exchange = await issuerExchange('a-n1', 55);
  const currentDate = new Date((exchange.epoch + 55 * 60) * 1000);
  const evidence = await jwtVerify(exchange.token, await importJWK(exchange.issuerKey), {
    audience: 'local-race-worker', issuer: 'https://room-u.invalid', currentDate,
  });
  assert.equal(evidence.payload.cnf.jkt, await calculateJwkThumbprint(exchange.runtimeKey));
  const proof = await jwtVerify(await exchange.prove('demo-local', 'race-runtime-exchange'),
    await importJWK(exchange.runtimeKey, 'EdDSA'), { audience: 'race-runtime-exchange', currentDate });
  assert.equal(proof.payload.subjectTokenId, evidence.payload.jti);
  assert.equal(proof.payload.nonce, 'demo-local');
});
