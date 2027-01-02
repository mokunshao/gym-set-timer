/**
 * Web Push 协议用到的底层工具：base64url、HKDF、ECDH 公钥导入。
 * 只依赖 WebCrypto（Workers 与 Node 都有），不引任何依赖，也不碰 Node API。
 */

/** 显式绑定 ArrayBuffer，方便直接传给 WebCrypto（它不接受 SharedArrayBuffer 视图） */
export type Bytes = Uint8Array<ArrayBuffer>

export const utf8 = (s: string): Bytes => new TextEncoder().encode(s)

export function b64uEncode(bytes: Bytes): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function b64uDecode(s: string): Bytes {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
  const bin = atob(b64 + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function concat(...parts: Bytes[]): Bytes {
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

const hmac = async (key: Bytes, data: Bytes): Promise<Bytes> => {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

/** HKDF-Extract（salt 为空时按规范用 32 字节 0） */
export function hkdfExtract(salt: Bytes, ikm: Bytes): Promise<Bytes> {
  return hmac(salt.length ? salt : new Uint8Array(32), ikm)
}

/** HKDF-Expand，只支持一次输出不超过 32 字节（Web Push 只用到 12/16/32） */
export async function hkdfExpand(prk: Bytes, info: Bytes, length: number): Promise<Bytes> {
  if (length > 32) throw new Error('HKDF 输出长度超过 32')
  const t = await hmac(prk, concat(info, new Uint8Array([1])))
  return t.slice(0, length)
}

/** 把 65 字节未压缩公钥 + 可选 32 字节私钥标量转成 JWK */
export function ecJwk(publicKey: Bytes, privateKey?: Bytes): JsonWebKey {
  if (publicKey.length !== 65 || publicKey[0] !== 4) throw new Error('不是未压缩的 P-256 公钥')
  return {
    kty: 'EC',
    crv: 'P-256',
    x: b64uEncode(publicKey.slice(1, 33)),
    y: b64uEncode(publicKey.slice(33, 65)),
    ...(privateKey ? { d: b64uEncode(privateKey) } : {}),
    ext: true,
  }
}

export function ecPublicKey(publicKey: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', ecJwk(publicKey), { name: 'ECDH', namedCurve: 'P-256' }, true, [])
}

export function ecPrivateKey(publicKey: Bytes, privateKey: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', ecJwk(publicKey, privateKey), { name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])
}

export function uint32be(n: number): Bytes {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff])
}
