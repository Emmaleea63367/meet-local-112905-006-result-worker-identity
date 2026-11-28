import { createServer } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const source = JSON.parse(readFileSync(new URL('../data/exchange.json', import.meta.url), 'utf8'));

async function input(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 64 * 1024) throw new Error('报文超过资料端接收限额');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function response(reply, status, result) {
  reply.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  reply.end(JSON.stringify(result));
}

export function createPartner() {
  const receipts = new Map();
  const keys = new Map((source.tables.attestationKeys ?? []).map(({ id }) => [
    id, generateKeyPairSync('ed25519'),
  ]));
  return createServer(async (request, reply) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (request.method === 'GET' && path === '/') {
      return response(reply, 200, { name: source.title, endpoints: Object.keys(source.tables) });
    }
    if (request.method === 'GET' && path === '/keys' && keys.size) {
      return response(reply, 200, [...keys].map(([keyRef, { publicKey }]) => ({
        keyRef, publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
      })));
    }
    const table = /^\/data\/([a-zA-Z]+)$/.exec(path)?.[1];
    if (request.method === 'GET' && table && Object.hasOwn(source.tables, table)) {
      return response(reply, 200, { clock: source.clock, rows: source.tables[table] });
    }
    const [, channel, receiptId] = /^\/([a-z]+)\/([A-Za-z0-9_-]+)$/.exec(path) ?? [];
    if (!channel || channel !== source.outlet) return response(reply, 404, { message: '资料不存在' });
    if (request.method === 'GET') {
      return receipts.has(receiptId)
        ? response(reply, 200, receipts.get(receiptId).receipt)
        : response(reply, 404, { message: '没有接件记录' });
    }
    if (request.method !== 'POST') return response(reply, 405, { message: '使用 POST 递交' });
    try {
      const body = await input(request);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('报文须为对象');
      const transport = request.headers['x-local-delivery'] ?? 'normal';
      if (!['normal', 'lost-before', 'lost-after'].includes(transport)) throw new Error('未知联调方式');
      if (transport === 'lost-before') return request.socket.destroy();
      const serialized = JSON.stringify(body);
      const previous = receipts.get(receiptId);
      if (previous) {
        if (previous.serialized !== serialized) return response(reply, 409, { message: '业务键已收到不同报文' });
        return response(reply, 200, previous.receipt);
      }
      const receipt = { id: receiptId, received: true };
      if (keys.size) {
        const key = keys.get(body.keyRef);
        if (!key || typeof body.payload !== 'string' || !/^[A-Za-z0-9_-]+$/.test(body.payload)) {
          return response(reply, 422, { message: '密钥编号或签名字节不可读' });
        }
        receipt.keyRef = body.keyRef;
        receipt.signature = sign(null, Buffer.from(body.payload, 'base64url'), key.privateKey).toString('base64url');
      }
      receipts.set(receiptId, { serialized, receipt });
      if (transport === 'lost-after') return request.socket.destroy();
      return response(reply, 201, receipt);
    } catch (error) {
      if (!reply.destroyed) return response(reply, 400, { message: error instanceof SyntaxError ? '无法读取 JSON 报文' : error.message });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3200);
  createPartner().listen(port, '127.0.0.1', function () {
    console.log(`${source.title}联调端 http://127.0.0.1:${this.address().port}`);
  });
}
