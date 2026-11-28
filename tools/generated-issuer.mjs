import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { calculateJwkThumbprint, SignJWT } from 'jose';
import { source } from './local-partner.mjs';

const issuerKeys = new Map();

export async function issuerExchange(attemptId, at = 75) {
  const attempt = source.tables.attempts.find(({ id }) => id === attemptId);
  if (!attempt) throw new Error('没有该调度尝试');
  const directory = source.tables.issuers.find(({ id }) => id === attempt.issuer);
  if (!issuerKeys.has(directory.id)) issuerKeys.set(directory.id, generateKeyPairSync('ed25519'));
  const authority = issuerKeys.get(directory.id);
  const runtime = generateKeyPairSync('ed25519');
  const issuerKey = { ...authority.publicKey.export({ format: 'jwk' }), kid: directory.id, alg: 'EdDSA' };
  const runtimeKey = runtime.publicKey.export({ format: 'jwk' });
  const epoch = 1760000000;
  const iat = epoch + at * 60;
  const jti = randomUUID();
  const token = await new SignJWT({
    run: attempt.id, build: attempt.build, machineRoom: directory.machineRoom,
    cnf: { jkt: await calculateJwkThumbprint(runtimeKey) },
  }).setProtectedHeader({ alg: 'EdDSA', kid: directory.id })
    .setIssuer(directory.issuer).setSubject(attempt.subject).setAudience('local-race-worker')
    .setIssuedAt(iat).setExpirationTime(iat + 180).setJti(jti).sign(authority.privateKey);
  return {
    at, epoch, issuerKey, runtimeKey, token,
    prove: (nonce, audience) => new SignJWT({ nonce, subjectTokenId: jti })
      .setProtectedHeader({ alg: 'EdDSA', jwk: runtimeKey }).setAudience(audience)
      .setIssuedAt(iat).setJti(randomUUID()).sign(runtime.privateKey),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const exchange = await issuerExchange(process.argv[2] ?? 'a-n1', Number(process.argv[3] ?? 55));
  const proof = await exchange.prove('local-check-17', 'race-runtime-exchange');
  console.log(JSON.stringify({ ...exchange, proof }, null, 2));
}
