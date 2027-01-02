import { describe, expect, it } from 'vitest'
import { type Bytes, b64uDecode, b64uEncode, ecJwk } from './crypto'
import { encryptWebPush } from './webpush'
import { vapidAuthorization } from './vapid'

// RFC 8291 Appendix A 的官方测试向量
const VECTOR = {
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  asPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  header:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
}

describe('Web Push 加密（RFC 8291）', () => {
  it('用 Appendix A 的中间值能算出完全一致的报文', async () => {
    const body = await encryptWebPush(
      b64uDecode(VECTOR.plaintext),
      { p256dh: VECTOR.uaPublic, auth: VECTOR.auth },
      {
        salt: b64uDecode(VECTOR.salt),
        asKeyPair: { publicKey: b64uDecode(VECTOR.asPublic), privateKey: b64uDecode(VECTOR.asPrivate) },
      },
    )
    expect(b64uEncode(body.slice(0, 86))).toBe(VECTOR.header)
    expect(b64uEncode(body.slice(86))).toBe(VECTOR.ciphertext)
  })

  it('每次加密都用新的临时密钥与 salt', async () => {
    const a = await encryptWebPush(new Uint8Array([1, 2, 3]), { p256dh: VECTOR.uaPublic, auth: VECTOR.auth })
    const b = await encryptWebPush(new Uint8Array([1, 2, 3]), { p256dh: VECTOR.uaPublic, auth: VECTOR.auth })
    expect(b64uEncode(a)).not.toBe(b64uEncode(b))
    expect(a.length).toBeGreaterThan(86)
  })

  it('用用户端私钥能解回原文（模拟浏览器解密）', async () => {
    const payload = new TextEncoder().encode('{"title":"休息结束","body":"下一个动作：腿举"}')
    const body = await encryptWebPush(payload, { p256dh: VECTOR.uaPublic, auth: VECTOR.auth })
    const decrypted = await decryptLikeBrowser(body, VECTOR.uaPublic, VECTOR.uaPrivate, VECTOR.auth)
    expect(new TextDecoder().decode(decrypted)).toBe('{"title":"休息结束","body":"下一个动作：腿举"}')
  })
})

describe('VAPID 签名（RFC 8292）', () => {
  it('生成的 JWT 能被公钥验签，且字段正确', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
    const rawPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
    const publicB64u = b64uEncode(rawPublic)

    const header = await vapidAuthorization({
      privateJwk: jwk,
      publicKey: publicB64u,
      subject: 'mailto:test@example.com',
      audience: 'https://fcm.googleapis.com',
      nowSec: 1_800_000_000,
    })
    const m = header.match(/^vapid t=([^,]+), k=(.+)$/)
    expect(m).not.toBeNull()
    const [, jwt, k] = m!
    expect(k).toBe(publicB64u)

    const parts = jwt!.split('.')
    expect(parts).toHaveLength(3)
    const payload = JSON.parse(new TextDecoder().decode(b64uDecode(parts[1]!)))
    expect(payload).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_800_000_000 + 43200, sub: 'mailto:test@example.com' })
    expect(JSON.parse(new TextDecoder().decode(b64uDecode(parts[0]!)))).toEqual({ typ: 'JWT', alg: 'ES256' })

    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      await crypto.subtle.importKey('jwk', ecJwk(rawPublic), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']),
      b64uDecode(parts[2]!),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    )
    expect(ok).toBe(true)
  })
})

/** 测试用：按 RFC 8188 / 8291 解密，模拟浏览器端行为 */
async function decryptLikeBrowser(body: Bytes, uaPublicB64u: string, uaPrivateB64u: string, authB64u: string) {
  const salt = body.slice(0, 16)
  const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0)
  const idlen = body[20]!
  const asPublic = body.slice(21, 21 + idlen)
  const ciphertext = body.slice(21 + idlen)
  const uaPublic = b64uDecode(uaPublicB64u)
  const uaPrivate = b64uDecode(uaPrivateB64u)
  const uaPrivateKey = await crypto.subtle.importKey('jwk', ecJwk(uaPublic, uaPrivate), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  const asPublicKey = await crypto.subtle.importKey('jwk', ecJwk(asPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asPublicKey }, uaPrivateKey, 256))

  const { hkdfExtract, hkdfExpand, concat, utf8 } = await import('./crypto')
  const ikm = await hkdfExpand(
    await hkdfExtract(b64uDecode(authB64u), ecdh),
    concat(utf8('WebPush: info\0'), uaPublic, asPublic),
    32,
  )
  const prk = await hkdfExtract(salt, ikm)
  const cek = await hkdfExpand(prk, utf8('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdfExpand(prk, utf8('Content-Encoding: nonce\0'), 12)
  expect(rs).toBe(4096)
  const key = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt'])
  const record = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, key, ciphertext),
  )
  // 去掉补位分隔符 0x02 及其后的补零
  const end = record.indexOf(2)
  return record.slice(0, end === -1 ? record.length : end)
}
