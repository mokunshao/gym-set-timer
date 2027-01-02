#!/usr/bin/env node
// 生成一对 Web Push 用的 VAPID 密钥（P-256），只在配置服务端时需要跑一次。
// 用法：node scripts/gen-vapid.mjs
import { webcrypto as crypto } from 'node:crypto'

const b64u = (bytes) => Buffer.from(bytes).toString('base64url')

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)

const publicKey = b64u(publicRaw)
const privateJwk = JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d, ext: true })

console.log('VAPID 公钥（写进前端订阅，也是 Worker 的 VAPID_PUBLIC_KEY）:\n')
console.log(publicKey)
console.log('\nVAPID 私钥 JWK（只放 Worker secret，别提交到仓库）:\n')
console.log(privateJwk)
console.log(`
接下来执行（把 <...> 换成上面的值）：

  npx wrangler secret put VAPID_SUBJECT --config worker/wrangler.toml      # 例如 mailto:you@example.com
  npx wrangler secret put VAPID_PUBLIC_KEY --config worker/wrangler.toml   # ${publicKey.slice(0, 24)}...
  npx wrangler secret put VAPID_PRIVATE_KEY --config worker/wrangler.toml  # 上面那串 JWK

  npm run deploy:worker

然后把 Worker 地址填到前端：VITE_PUSH_API=https://gym-set-timer-push.<你的子域>.workers.dev
`)
