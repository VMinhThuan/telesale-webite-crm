import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { R2_CONFIG } from './trainingStorage.service'

/**
 * Lớp lưu trữ trừu tượng cho Chat V2.
 * - R2ChatStorage: Cloudflare R2 (dùng thật)
 * - MemoryChatStorage: bộ nhớ (dùng cho test)
 */
export interface ChatStorage {
  putJson(key: string, value: unknown): Promise<void>
  getJson<T>(key: string): Promise<T | null>
  /** Liệt kê key theo thứ tự tăng dần, bắt đầu SAU startAfter */
  list(prefix: string, opts?: { startAfter?: string; max?: number }): Promise<string[]>
  /** Tải tệp lên, trả về đường dẫn công khai */
  putFile(key: string, body: Blob, contentType: string): Promise<string>
  remove(key: string): Promise<void>
}

const isNotFound = (err: any): boolean =>
  err?.name === 'NoSuchKey' ||
  err?.Code === 'NoSuchKey' ||
  err?.$metadata?.httpStatusCode === 404

export class R2ChatStorage implements ChatStorage {
  private client: S3Client | null = null

  private getClient(): S3Client {
    if (this.client) return this.client
    const { accountId, accessKeyId, secretAccessKey } = R2_CONFIG
    if (!accountId || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'Chưa cấu hình R2 credentials trong .env (VITE_R2_ACCOUNT_ID, VITE_R2_ACCESS_KEY_ID, VITE_R2_SECRET_ACCESS_KEY).',
      )
    }
    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    })
    return this.client
  }

  async putJson(key: string, value: unknown): Promise<void> {
    await this.getClient().send(
      new PutObjectCommand({
        Bucket: R2_CONFIG.bucketName,
        Key: key,
        Body: new TextEncoder().encode(JSON.stringify(value)),
        ContentType: 'application/json',
        CacheControl: 'no-store',
      }),
    )
  }

  async getJson<T>(key: string): Promise<T | null> {
    try {
      const res = await this.getClient().send(
        new GetObjectCommand({ Bucket: R2_CONFIG.bucketName, Key: key }),
      )
      if (!res.Body) return null
      return JSON.parse(await res.Body.transformToString()) as T
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
  }

  async list(prefix: string, opts: { startAfter?: string; max?: number } = {}): Promise<string[]> {
    const max = opts.max ?? 200
    const keys: string[] = []
    let token: string | undefined
    let startAfter = opts.startAfter
    do {
      const res = await this.getClient().send(
        new ListObjectsV2Command({
          Bucket: R2_CONFIG.bucketName,
          Prefix: prefix,
          StartAfter: token ? undefined : startAfter,
          ContinuationToken: token,
          MaxKeys: Math.min(1000, max - keys.length),
        }),
      )
      ;(res.Contents || []).forEach((o) => o.Key && keys.push(o.Key))
      token = res.IsTruncated && keys.length < max ? res.NextContinuationToken : undefined
      startAfter = undefined
    } while (token)
    return keys.slice(0, max)
  }

  async putFile(key: string, body: Blob, contentType: string): Promise<string> {
    const bytes = new Uint8Array(await body.arrayBuffer())
    await this.getClient().send(
      new PutObjectCommand({
        Bucket: R2_CONFIG.bucketName,
        Key: key,
        Body: bytes,
        ContentType: contentType || 'application/octet-stream',
      }),
    )
    return `${R2_CONFIG.publicUrl.replace(/\/$/, '')}/${key}`
  }

  async remove(key: string): Promise<void> {
    await this.getClient().send(
      new DeleteObjectCommand({ Bucket: R2_CONFIG.bucketName, Key: key }),
    )
  }
}

/** Lưu trong bộ nhớ — dùng cho test; nhiều "người dùng" có thể dùng chung một đối tượng */
export class MemoryChatStorage implements ChatStorage {
  readonly data = new Map<string, unknown>()
  readonly files = new Map<string, Blob>()
  failNextPut = false

  async putJson(key: string, value: unknown): Promise<void> {
    if (this.failNextPut) {
      this.failNextPut = false
      throw new Error('Failed to fetch')
    }
    this.data.set(key, JSON.parse(JSON.stringify(value)))
  }

  async getJson<T>(key: string): Promise<T | null> {
    return this.data.has(key) ? (JSON.parse(JSON.stringify(this.data.get(key))) as T) : null
  }

  async list(prefix: string, opts: { startAfter?: string; max?: number } = {}): Promise<string[]> {
    return Array.from(this.data.keys())
      .filter((k) => k.startsWith(prefix) && (!opts.startAfter || k > opts.startAfter))
      .sort()
      .slice(0, opts.max ?? 200)
  }

  async putFile(key: string, body: Blob): Promise<string> {
    this.files.set(key, body)
    return `https://files.test/${key}`
  }

  async remove(key: string): Promise<void> {
    this.data.delete(key)
  }
}

let shared: ChatStorage | null = null
/** Dùng cho test: thay kho lưu trữ mặc định (R2) */
export function setChatStorage(storage: ChatStorage | null): void {
  shared = storage
}

export function getChatStorage(): ChatStorage {
  if (!shared) shared = new R2ChatStorage()
  return shared
}
