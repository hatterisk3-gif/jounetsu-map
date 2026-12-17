#!/usr/bin/env node
/**
 * Web Push (VAPID P-256) 鍵ペア生成スクリプト
 * 使い方: node scripts/generate-vapid-keys.mjs
 */
import crypto from 'node:crypto';

function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pubJwk = publicKey.export({ format: 'jwk' });
const privJwk = privateKey.export({ format: 'jwk' });

const xBuf = Buffer.from(pubJwk.x, 'base64url');
const yBuf = Buffer.from(pubJwk.y, 'base64url');
const dBuf = Buffer.from(privJwk.d, 'base64url');

const uncompressedPub = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);
const vapidPublicKey = toBase64Url(uncompressedPub);
const vapidPrivateKey = toBase64Url(dBuf);

console.log('VAPID_PUBLIC_KEY=' + vapidPublicKey);
console.log('VAPID_PRIVATE_KEY=' + vapidPrivateKey);
console.log('');
console.log('Supabase Secrets 設定コマンド例:');
console.log(`npx supabase secrets set VAPID_PUBLIC_KEY="${vapidPublicKey}" VAPID_PRIVATE_KEY="${vapidPrivateKey}" VAPID_SUBJECT="mailto:admin@passionmap.local"`);
