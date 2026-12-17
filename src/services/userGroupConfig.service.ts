import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import {
  defaultUserGroupsConfig,
  normalizeUserGroupsConfig,
  UserGroup,
  UserGroupsConfigFile,
} from '../types/userGroupConfig'
import { R2_CONFIG } from './trainingStorage.service'

const LOCAL_STORAGE_KEY = 'salesflow_user_groups_config_fallback'
const CONFIG_FILE_KEY = 'user-groups-config.json'

/**
 * Lưu danh sách nhóm CTV (trưởng nhóm, thành viên) trên Cloudflare R2: user-groups-config.json
 * Tách riêng khỏi user-roles-config.json để việc lưu vai trò Sale và lưu nhóm không ghi đè lẫn nhau.
 */
class UserGroupConfigService {
  private s3Client: S3Client | null = null

  private getS3Client(): S3Client {
    if (this.s3Client) return this.s3Client

    const { accountId, accessKeyId, secretAccessKey } = R2_CONFIG
    if (!accountId || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'Chưa cấu hình R2 credentials trong .env (VITE_R2_ACCOUNT_ID, VITE_R2_ACCESS_KEY_ID, VITE_R2_SECRET_ACCESS_KEY).',
      )
    }

    this.s3Client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    })
    return this.s3Client
  }

  private saveFallbackLocal(config: UserGroupsConfigFile): void {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config))
    } catch {
      // ignore storage quota errors
    }
  }

  getFallbackConfig(): UserGroupsConfigFile {
    try {
      const cached = localStorage.getItem(LOCAL_STORAGE_KEY)
      if (cached) return normalizeUserGroupsConfig(JSON.parse(cached))
    } catch {
      // ignore
    }
    return normalizeUserGroupsConfig(defaultUserGroupsConfig)
  }

  /**
   * Đọc danh sách nhóm qua CDN công khai của R2 (fallback S3 → localStorage)
   */
  async getConfig(): Promise<UserGroupsConfigFile> {
    try {
      const publicBase = R2_CONFIG.publicUrl.replace(/\/$/, '')
      const response = await fetch(`${publicBase}/${CONFIG_FILE_KEY}?t=${Date.now()}`, {
        cache: 'no-store',
      })
      if (response.ok) {
        const config = normalizeUserGroupsConfig(await response.json())
        this.saveFallbackLocal(config)
        return config
      }
      if (response.status === 404) {
        return this.getFallbackConfig()
      }
    } catch (err) {
      console.warn('[UserGroupConfig] Không thể tải từ CDN R2, thử đọc trực tiếp từ S3:', err)
    }
    return this.getLatestConfigFromStorage()
  }

  /**
   * Đọc bản mới nhất trực tiếp từ S3 (không dính cache CDN) trước khi chỉnh sửa
   */
  async getLatestConfigFromStorage(): Promise<UserGroupsConfigFile> {
    try {
      const res = await this.getS3Client().send(
        new GetObjectCommand({ Bucket: R2_CONFIG.bucketName, Key: CONFIG_FILE_KEY }),
      )
      if (res.Body) {
        const config = normalizeUserGroupsConfig(JSON.parse(await res.Body.transformToString()))
        this.saveFallbackLocal(config)
        return config
      }
    } catch (err) {
      console.warn('[UserGroupConfig] Chưa có file nhóm trên R2 hoặc lỗi đọc S3, dùng dự phòng:', err)
    }
    return this.getFallbackConfig()
  }

  async saveConfig(config: UserGroupsConfigFile, updatedBy?: string): Promise<UserGroupsConfigFile> {
    const updatedConfig: UserGroupsConfigFile = {
      ...normalizeUserGroupsConfig(config),
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || config.updatedBy || 'admin',
    }

    await this.getS3Client().send(
      new PutObjectCommand({
        Bucket: R2_CONFIG.bucketName,
        Key: CONFIG_FILE_KEY,
        Body: new TextEncoder().encode(JSON.stringify(updatedConfig, null, 2)),
        ContentType: 'application/json',
        CacheControl: 'no-cache',
      }),
    )

    this.saveFallbackLocal(updatedConfig)
    return updatedConfig
  }

  /**
   * Đọc bản mới nhất → áp dụng thay đổi → ghi lại, giảm nguy cơ ghi đè thay đổi của Admin khác
   */
  async updateGroups(
    mutate: (groups: UserGroup[]) => UserGroup[],
    updatedBy?: string,
  ): Promise<UserGroupsConfigFile> {
    const latest = await this.getLatestConfigFromStorage()
    return this.saveConfig({ ...latest, groups: mutate(latest.groups) }, updatedBy)
  }
}

export const userGroupConfigService = new UserGroupConfigService()
export default userGroupConfigService
