import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import {
  BannerConfig,
  BannerItem,
  TelesaleConfigFile,
  TelesaleScript,
} from '../types/telesaleConfig'
import { ErpSource } from '../types/api'
import { R2_CONFIG } from './trainingStorage.service'

/** File kịch bản tư vấn riêng cho từng ERP (banner vẫn dùng chung telesale-config.json) */
export const scriptsKeyFor = (erp: ErpSource) => `telesale-scripts/${erp}.json`

/** Kịch bản mặc định khi ERP chưa có dữ liệu. locnuoc365 giữ kịch bản cũ, zomzem bắt đầu mới */
export function defaultScriptsFor(erp: ErpSource): TelesaleScript[] {
  if (erp === 'zomzem') {
    return [
      {
        id: 'script-01',
        name: 'Kịch bản mới',
        title: 'Kịch bản tư vấn Zomzem',
        steps: [
          'Chưa có kịch bản cho Zomzem. Admin bấm biểu tượng bút chì để soạn kịch bản tư vấn.',
        ],
      },
    ]
  }
  return defaultTelesaleConfig.scripts
}

function parseScripts(data: any): TelesaleScript[] | null {
  const list = Array.isArray(data) ? data : data?.scripts
  return Array.isArray(list) && list.length > 0 ? list : null
}

export const defaultTelesaleConfig: TelesaleConfigFile = {
  version: '1.0',
  updatedAt: new Date().toISOString(),
  banners: {
    intervalSeconds: 5,
    autoPlay: true,
    items: [],
  },
  scripts: [
    {
      id: 'script-01',
      name: 'Bảo dưỡng / Thay lõi',
      title: 'Tư vấn máy lọc nước',
      steps: [
        'Em chào anh/chị, em là tư vấn viên từ Lọc Nước 365. Em liên hệ để hỗ trợ kiểm tra định kỳ chất lượng nguồn nước nhà mình ạ.',
        'Dạ không biết lần gần nhất gia đình mình thay bộ lõi thô 1, 2, 3 là khi nào rồi ạ?',
        'Hiện tại vòi nước nhà mình chảy có mạnh không, nước có mùi vị lạ hay máy có phát ra tiếng ồn không ạ?',
        'Bên em đang có chương trình kỹ thuật viên qua kiểm tra máy, đo nồng độ TDS miễn phí tại nhà. Em hẹn lịch vào ca sáng hay chiều tiện cho gia đình mình ạ?',
      ],
    },
  ],
}

class TelesaleConfigService {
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

  /**
   * Lấy cấu hình Telesale (Banners & Scripts) từ Cloudflare R2
   */
  async getConfig(): Promise<TelesaleConfigFile> {
    try {
      const publicBase = R2_CONFIG.publicUrl.replace(/\/$/, '')
      const response = await fetch(
        `${publicBase}/telesale-config.json?t=${Date.now()}`,
        {
          cache: 'no-store',
        },
      )

      if (response.ok) {
        const data = await response.json()
        if (data && data.banners && Array.isArray(data.scripts)) {
          return {
            version: data.version || defaultTelesaleConfig.version,
            updatedAt: data.updatedAt || defaultTelesaleConfig.updatedAt,
            banners: {
              intervalSeconds: Number(data.banners.intervalSeconds) || 5,
              autoPlay: data.banners.autoPlay !== false,
              items: Array.isArray(data.banners.items) ? data.banners.items : [],
            },
            scripts: Array.isArray(data.scripts)
              ? data.scripts
              : defaultTelesaleConfig.scripts,
          }
        }
      }
    } catch (err) {
      console.warn('Chưa tìm thấy telesale-config.json trên R2, sử dụng mặc định.', err)
    }

    return defaultTelesaleConfig
  }

  /**
   * Đọc trực tiếp file cấu hình từ S3 R2 Storage (mới nhất 100%, không qua CDN caching)
   */
  async getLatestConfigFromStorage(): Promise<TelesaleConfigFile> {
    try {
      const s3 = this.getS3Client()
      const res = await s3.send(
        new GetObjectCommand({
          Bucket: R2_CONFIG.bucketName,
          Key: 'telesale-config.json',
        }),
      )
      if (res.Body) {
        const str = await res.Body.transformToString()
        const data = JSON.parse(str)
        if (data && data.banners && Array.isArray(data.scripts)) {
          return {
            version: data.version || defaultTelesaleConfig.version,
            updatedAt: data.updatedAt || defaultTelesaleConfig.updatedAt,
            banners: {
              intervalSeconds: Number(data.banners.intervalSeconds) || 5,
              autoPlay: data.banners.autoPlay !== false,
              items: Array.isArray(data.banners.items) ? data.banners.items : [],
            },
            scripts: Array.isArray(data.scripts)
              ? data.scripts
              : defaultTelesaleConfig.scripts,
          }
        }
      }
    } catch (err) {
      console.warn('Lỗi khi đọc trực tiếp telesale-config.json từ S3, chuyển sang đọc CDN:', err)
    }

    return this.getConfig()
  }

  /**
   * Ghi đè file telesale-config.json lên R2
   */
  async saveConfig(config: TelesaleConfigFile): Promise<TelesaleConfigFile> {
    const s3 = this.getS3Client()
    const updatedConfig: TelesaleConfigFile = {
      ...config,
      updatedAt: new Date().toISOString(),
    }

    const jsonString = JSON.stringify(updatedConfig, null, 2)
    const encoder = new TextEncoder()
    const bodyUint8Array = encoder.encode(jsonString)

    await s3.send(
      new PutObjectCommand({
        Bucket: R2_CONFIG.bucketName,
        Key: 'telesale-config.json',
        Body: bodyUint8Array,
        ContentType: 'application/json',
        CacheControl: 'no-cache',
      }),
    )

    return updatedConfig
  }

  /**
   * Upload ảnh banner lên Cloudflare R2 và thêm vào danh sách banners
   */
  async uploadBannerImage(file: File, title?: string, linkUrl?: string): Promise<BannerItem> {
    const s3 = this.getS3Client()

    const extension = file.name.substring(file.name.lastIndexOf('.')) || '.jpg'
    const rawBaseName = file.name
      .substring(0, file.name.lastIndexOf('.'))
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .toLowerCase()
    const safeKey = `banners/${Date.now()}_${rawBaseName}${extension}`

    const buffer = await file.arrayBuffer()
    const uint8Array = new Uint8Array(buffer)

    await s3.send(
      new PutObjectCommand({
        Bucket: R2_CONFIG.bucketName,
        Key: safeKey,
        Body: uint8Array,
        ContentType: file.type || 'image/jpeg',
      }),
    )

    const publicBase = R2_CONFIG.publicUrl.replace(/\/$/, '')
    const imageUrl = `${publicBase}/${safeKey}`

    const newBanner: BannerItem = {
      id: `banner-${Date.now()}`,
      title: title?.trim() || file.name.replace(/\.[^/.]+$/, ''),
      imageUrl,
      linkUrl: linkUrl?.trim() || '',
      createdAt: new Date().toISOString(),
    }

    // Đọc config hiện tại TRỰC TIẾP TỪ STORAGE (chống cache đè)
    const currentConfig = await this.getLatestConfigFromStorage()
    currentConfig.banners.items.push(newBanner)
    await this.saveConfig(currentConfig)

    return newBanner
  }

  /**
   * Xóa ảnh banner khỏi R2 và cập nhật lại config
   */
  async deleteBanner(bannerId: string): Promise<void> {
    // Đọc config mới nhất trực tiếp từ Storage (chống race-condition)
    const currentConfig = await this.getLatestConfigFromStorage()
    const bannerToDelete = currentConfig.banners.items.find(
      (b) => String(b.id) === String(bannerId),
    )

    if (bannerToDelete) {
      try {
        const s3 = this.getS3Client()
        if (bannerToDelete.imageUrl.includes('/banners/')) {
          const key = bannerToDelete.imageUrl.substring(
            bannerToDelete.imageUrl.indexOf('banners/'),
          )
          await s3.send(
            new DeleteObjectCommand({
              Bucket: R2_CONFIG.bucketName,
              Key: key,
            }),
          )
        }
      } catch (err) {
        console.warn('Không thể xóa file ảnh vật lý trên R2:', err)
      }
    }

    // CHỈ LỌC BỎ DUY NHẤT BANNER CÓ ID NÀY, BẢO TOÀN TẤT CẢ BANNER KHÁC
    currentConfig.banners.items = currentConfig.banners.items.filter(
      (b) => String(b.id) !== String(bannerId),
    )
    await this.saveConfig(currentConfig)
  }

  /**
   * Cập nhật cài đặt banner (thời gian chuyển ảnh, tự động chạy)
   */
  async updateBannerSettings(settings: Partial<BannerConfig>): Promise<BannerConfig> {
    const currentConfig = await this.getLatestConfigFromStorage()
    currentConfig.banners = {
      ...currentConfig.banners,
      ...settings,
    }
    await this.saveConfig(currentConfig)
    return currentConfig.banners
  }

  /**
   * Đọc kịch bản của một ERP (CDN). locnuoc365 chưa có file riêng thì dùng kịch bản cũ trong telesale-config.json.
   */
  async getScripts(erp: ErpSource): Promise<TelesaleScript[]> {
    try {
      const publicBase = R2_CONFIG.publicUrl.replace(/\/$/, '')
      const res = await fetch(`${publicBase}/${scriptsKeyFor(erp)}?t=${Date.now()}`, {
        cache: 'no-store',
      })
      if (res.ok) {
        const found = parseScripts(await res.json())
        if (found) return found
      }
    } catch (err) {
      console.warn('Chưa có file kịch bản riêng cho', erp, err)
    }
    return this.legacyScripts(erp)
  }

  private async legacyScripts(erp: ErpSource): Promise<TelesaleScript[]> {
    if (erp !== 'locnuoc365') return defaultScriptsFor(erp)
    const cfg = await this.getConfig()
    return cfg.scripts.length > 0 ? cfg.scripts : defaultScriptsFor(erp)
  }

  /** Đọc trực tiếp từ R2 (mới nhất, không qua CDN) trước khi ghi để tránh ghi đè */
  async getLatestScriptsFromStorage(erp: ErpSource): Promise<TelesaleScript[]> {
    try {
      const res = await this.getS3Client().send(
        new GetObjectCommand({ Bucket: R2_CONFIG.bucketName, Key: scriptsKeyFor(erp) }),
      )
      if (res.Body) {
        const found = parseScripts(JSON.parse(await res.Body.transformToString()))
        if (found) return found
      }
    } catch (err) {
      console.warn('Chưa đọc được file kịch bản riêng, dùng dữ liệu gốc:', err)
    }
    return this.legacyScripts(erp)
  }

  private async writeScripts(erp: ErpSource, scripts: TelesaleScript[]): Promise<void> {
    const body = JSON.stringify({ version: '1.0', updatedAt: new Date().toISOString(), scripts }, null, 2)
    await this.getS3Client().send(
      new PutObjectCommand({
        Bucket: R2_CONFIG.bucketName,
        Key: scriptsKeyFor(erp),
        Body: new TextEncoder().encode(body),
        ContentType: 'application/json',
        CacheControl: 'no-cache',
      }),
    )
  }

  /**
   * Cập nhật hoặc thêm mới một kịch bản của ERP
   */
  async saveScript(erp: ErpSource, script: TelesaleScript): Promise<TelesaleScript> {
    const scripts = [...(await this.getLatestScriptsFromStorage(erp))]
    const index = scripts.findIndex((s) => s.id === script.id)
    if (index >= 0) scripts[index] = script
    else scripts.push(script)
    await this.writeScripts(erp, scripts)
    return script
  }

  /**
   * Xóa một kịch bản của ERP theo ID
   */
  async deleteScript(erp: ErpSource, scriptId: string): Promise<void> {
    const scripts = (await this.getLatestScriptsFromStorage(erp)).filter((s) => s.id !== scriptId)
    await this.writeScripts(erp, scripts)
  }
}

export const telesaleConfigService = new TelesaleConfigService()

