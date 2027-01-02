import { b64uDecode, b64uEncode, utf8 } from './crypto'

export interface VapidOptions {
  /** 私钥 JWK（含 d） */
  privateJwk: JsonWebKey
  /** 公钥（base64url，未压缩 65 字节），用于 Authorization 的 k= 参数 */
  publicKey: string
  /** mailto: 或 https: 形式的联系方式 */
  subject: string
  /** 推送服务 origin，例如 https://fcm.googleapis.com */
  audience: string
  /** 当前时间（秒） */
  nowSec?: number
}

/** RFC 8292：生成 `vapid t=<jwt>, k=<pubkey>` 请求头 */
export async function vapidAuthorization(options: VapidOptions): Promise<string> {
  const now = options.nowSec ?? Math.floor(Date.now() / 1000)
  const header = b64uEncode(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const payload = b64uEncode(
    utf8(JSON.stringify({ aud: options.audience, exp: now + 12 * 3600, sub: options.subject })),
  )
  const signingInput = utf8(`${header}.${payload}`)

  const key = await crypto.subtle.importKey(
    'jwk',
    { ...options.privateJwk, kty: 'EC', crv: 'P-256' },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  // WebCrypto 的 ECDSA 输出就是 JWT 需要的 r||s（64 字节），无需 DER 转换
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, signingInput))
  return `vapid t=${header}.${payload}.${b64uEncode(signature)}, k=${options.publicKey}`
}

/** 把 base64url 的私钥标量 + 公钥拼成 JWK，方便存成一个 secret */
export function vapidJwkFromRaw(publicKeyB64u: string, privateKeyB64u: string): JsonWebKey {
  const pub = b64uDecode(publicKeyB64u)
  return {
    kty: 'EC',
    crv: 'P-256',
    x: b64uEncode(pub.slice(1, 33)),
    y: b64uEncode(pub.slice(33, 65)),
    d: privateKeyB64u,
    ext: true,
  }
}
