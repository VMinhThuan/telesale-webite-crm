import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { ErpSource } from '../types/api'
import {
  defaultKanbanConfig,
  getKanbanAssignmentKey,
  KanbanColumnDef,
  KanbanConfigFile,
  KanbanCustomerAssignment,
  mergeWithDefaultColumns,
} from '../types/kanbanConfig'
import { R2_CONFIG } from './trainingStorage.service'

const LOCAL_STORAGE_KEY = 'salesflow_lead_kanban_config_fallback'
const CONFIG_FILE_KEY = 'lead-kanban-config.json'

class KanbanConfigService {
  private s3Client: S3Client | null = null

  private getS3Client(): S3Client {
    if (this.s3Client) {
      return this.s3Client
    }

    const { accountId, accessKeyId, secretAccessKey } = R2_CONFIG

    if (!accountId || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'Chưa cấu hình R2 credentials trong .env (VITE_R2_ACCOUNT_ID, VITE_R2_ACCESS_KEY_ID, VITE_R2_SECRET_ACCESS_KEY).',
      )
    }

    this.s3Client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    })

    return this.s3Client
  }

  private normalizeConfig(data: any): KanbanConfigFile {
    return {
      version: data?.version || defaultKanbanConfig.version,
      updatedAt: data?.updatedAt || defaultKanbanConfig.updatedAt,
      updatedBy: data?.updatedBy,
      columns: mergeWithDefaultColumns(Array.isArray(data?.columns) ? data.columns : undefined),
      assignments:
        data?.assignments && typeof data.assignments === 'object' ? data.assignments : {},
    }
  }

  private saveFallbackLocal(config: KanbanConfigFile): void {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config))
    } catch {
      // ignore storage quota errors
    }
  }

  getFallbackConfig(): KanbanConfigFile {
    try {
      const cached = localStorage.getItem(LOCAL_STORAGE_KEY)
      if (cached) {
        const parsed = JSON.parse(cached)
        if (parsed && typeof parsed === 'object') {
          return this.normalizeConfig(parsed)
        }
      }
    } catch {
      // ignore
    }
    return this.normalizeConfig(defaultKanbanConfig)
  }

  /**
   * Đọc cấu hình Kanban từ Cloudflare R2 qua CDN (fallback sang localStorage hoặc S3)
   */
  async getConfig(): Promise<KanbanConfigFile> {
    try {
      const publicBase = R2_CONFIG.publicUrl.replace(/\/$/, '')
      const response = await fetch(`${publicBase}/${CONFIG_FILE_KEY}?t=${Date.now()}`, {
        cache: 'no-store',
      })

      if (response.ok) {
        const data = await response.json()
        const config = this.normalizeConfig(data)
        this.saveFallbackLocal(config)
        return config
      } else if (response.status === 404) {
        return this.getFallbackConfig()
      }
    } catch (err) {
      console.warn('[KanbanConfig] Không thể tải từ CDN R2, thử đọc trực tiếp từ S3:', err)
    }

    return this.getLatestConfigFromStorage()
  }

  /**
   * Đọc trực tiếp từ S3 R2 Storage (bản mới nhất không dính cache CDN)
   */
  async getLatestConfigFromStorage(): Promise<KanbanConfigFile> {
    try {
      const s3 = this.getS3Client()
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: R2_CONFIG.bucketName,
          Key: CONFIG_FILE_KEY,
        }),
      )

      if (res.Body) {
        const str = await res.Body.transformToString()
        const data = JSON.parse(str)
        const config = this.normalizeConfig(data)
        this.saveFallbackLocal(config)
        return config
      }
    } catch (err) {
      console.warn('[KanbanConfig] Chưa có file trên R2 hoặc lỗi đọc S3, dùng cấu hình dự phòng:', err)
    }

    return this.getFallbackConfig()
  }

  /**
   * Ghi đè file lead-kanban-config.json lên Cloudflare R2
   */
  async saveConfig(config: KanbanConfigFile, updatedBy?: string): Promise<KanbanConfigFile> {
    const s3 = this.getS3Client()
    const updatedConfig: KanbanConfigFile = {
      ...this.normalizeConfig(config),
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || config.updatedBy || 'admin',
    }

    const jsonString = JSON.stringify(updatedConfig, null, 2)
    const bodyUint8Array = new TextEncoder().encode(jsonString)

    await s3.send(
      new PutObjectCommand({
        Bucket: R2_CONFIG.bucketName,
        Key: CONFIG_FILE_KEY,
        Body: bodyUint8Array,
        ContentType: 'application/json',
        CacheControl: 'no-cache',
      }),
    )

    this.saveFallbackLocal(updatedConfig)
    return updatedConfig
  }

  /**
   * Admin lưu danh sách cột Kanban (luôn đọc bản assignments mới nhất từ R2 để tránh ghi đè)
   */
  async saveColumns(
    columns: KanbanColumnDef[],
    updatedBy?: string,
  ): Promise<KanbanConfigFile> {
    const latest = await this.getLatestConfigFromStorage()
    const normalizedCols = mergeWithDefaultColumns(columns)
    const validIds = new Set(normalizedCols.map((c) => c.id))

    // Tự động dọn ánh xạ của các cột tùy chỉnh đã bị xóa
    const cleanedAssignments: Record<string, KanbanCustomerAssignment> = {}
    Object.entries(latest.assignments || {}).forEach(([k, v]) => {
      if (v && validIds.has(v.column_id)) {
        cleanedAssignments[k] = v
      }
    })

    return this.saveConfig(
      {
        ...latest,
        columns: normalizedCols,
        assignments: cleanedAssignments,
      },
      updatedBy,
    )
  }

  /**
   * Gán 1 khách hàng vào một cột Kanban cụ thể (lưu ánh xạ + snapshot lên R2)
   */
  async assignCustomer(
    assignment: Omit<KanbanCustomerAssignment, 'updatedAt'>,
    updatedBy?: string,
  ): Promise<KanbanConfigFile> {
    const latest = await this.getLatestConfigFromStorage()
    const key = getKanbanAssignmentKey(assignment.customer_id, assignment.source_erp)
    const nextAssignments: Record<string, KanbanCustomerAssignment> = {
      ...(latest.assignments || {}),
      [key]: {
        ...assignment,
        updatedAt: new Date().toISOString(),
      },
    }

    return this.saveConfig(
      {
        ...latest,
        assignments: nextAssignments,
      },
      updatedBy,
    )
  }

  /**
   * Gỡ ánh xạ cột tùy chỉnh của 1 khách hàng (khi chuyển về trạng thái mặc định của ERP)
   */
  async removeCustomerAssignment(
    customerId: number,
    sourceErp: ErpSource,
    updatedBy?: string,
  ): Promise<KanbanConfigFile> {
    const latest = await this.getLatestConfigFromStorage()
    const key = getKanbanAssignmentKey(customerId, sourceErp)
    if (!latest.assignments || !latest.assignments[key]) {
      return latest
    }

    const nextAssignments = { ...latest.assignments }
    delete nextAssignments[key]

    return this.saveConfig(
      {
        ...latest,
        assignments: nextAssignments,
      },
      updatedBy,
    )
  }
}

export const kanbanConfigService = new KanbanConfigService()
export default kanbanConfigService
