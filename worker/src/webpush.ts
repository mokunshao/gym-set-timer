import {
  type Bytes, b64uDecode, b64uEncode, concat, ecPrivateKey, ecPublicKey, hkdfExpand, hkdfExtract, uint32be, utf8,
} from './crypto'

/** 浏览器 pushManager.subscribe 返回的 keys */
export interface PushKeys {
  /** 用户端 P-256 公钥（未压缩，base64url） */
  p256dh: string
  /** 16 字节认证密钥（base64url） */
  auth: string
}

export interface EncryptOptions {
  /** 固定 salt（测试用），不传则随机 */
  salt?: Bytes
  /** 固定的应用服务器密钥对（测试用），不传则每次新建 */
  asKeyPair?: { publicKey: Bytes; privateKey: Bytes }
}

const RECORD_SIZE = 4096
const CEK_INFO = utf8('Content-Encoding: aes128gcm\0')
const NONCE_INFO = utf8('Content-Encoding: nonce\0')

/**
 * RFC 8291（aes128gcm 内容编码）加密一条 Web Push 消息。
 * 返回可直接作为 POST body 的字节流：header || ciphertext||tag。
 */
export async function encryptWebPush(
  payload: Bytes,
  keys: PushKeys,
  options: EncryptOptions = {},
): Promise<Bytes> {
  const uaPublic = b64uDecode(keys.p256dh)
  const authSecret = b64uDecode(keys.auth)

  let asPublic: Bytes
  let myPrivate: Bytes
  if (options.asKeyPair) {
    asPublic = options.asKeyPair.publicKey
    myPrivate = options.asKeyPair.privateKey
  } else {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
    myPrivate = new Uint8Array(await crypto.subtle.exportKey('jwk', pair.privateKey).then((j) => b64uDecode(j.d!)))
  }

  // 1. ECDH 共享密钥
  const asPrivateKey = await ecPrivateKey(asPublic, myPrivate)
  const uaPublicKey = await ecPublicKey(uaPublic)
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPublicKey }, asPrivateKey, 256),
  )

  // 2. IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info"\0 || ua_public || as_public)
  const keyInfo = concat(utf8('WebPush: info\0'), uaPublic, asPublic)
  const ikm = await hkdfExpand(await hkdfExtract(authSecret, ecdhSecret), keyInfo, 32)

  // 3. 内容密钥与 nonce
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const prk = await hkdfExtract(salt, ikm)
  const cek = await hkdfExpand(prk, CEK_INFO, 16)
  const nonce = await hkdfExpand(prk, NONCE_INFO, 12)

  // 4. 头部：salt(16) || rs(4) || idlen(1) || as_public(65)
  const header = concat(salt, uint32be(RECORD_SIZE), new Uint8Array([asPublic.length]), asPublic)

  // 5. 明文末尾加 0x02 表示这是最后一条记录
  const record = concat(payload, new Uint8Array([2]))

  const cekKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt'])
  // RFC 8188 §2：aes128gcm 的 additional data 必须是空序列，头部只随报文传输
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, cekKey, record),
  )

  return concat(header, ciphertext)
}

export { b64uDecode, b64uEncode }
