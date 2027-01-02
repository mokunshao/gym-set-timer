// Worker 运行时的最小类型声明：只声明本项目用到的部分，避免引入额外依赖

interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
  deleteAll(): Promise<void>
  setAlarm(scheduledTime: number | Date): Promise<void>
  deleteAlarm(): Promise<void>
}

interface DurableObjectState {
  storage: DurableObjectStorage
}

interface DurableObjectId {
  toString(): string
}

interface DurableObjectStub {
  fetch(input: string | Request, init?: RequestInit): Promise<Response>
}

interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId
  get(id: DurableObjectId): DurableObjectStub
}

interface Env {
  /** base64url 的 VAPID 公钥（65 字节未压缩 P-256） */
  VAPID_PUBLIC_KEY: string
  /** VAPID 私钥 JWK（JSON 字符串，含 d） */
  VAPID_PRIVATE_KEY: string
  /** mailto: 或 https: 联系方式 */
  VAPID_SUBJECT: string
  /** 每天最多登记多少条推送，超过就自动停（默认 500） */
  DAILY_PUSH_LIMIT?: string
  REST_ALARM: DurableObjectNamespace
  QUOTA: DurableObjectNamespace
}
