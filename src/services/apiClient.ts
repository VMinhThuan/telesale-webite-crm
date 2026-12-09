import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios'
import { ErpSource } from '../types/api'

const TOKEN_KEY = 'salesflow_access_token'
const TOKEN_KEY_ZOMZEM = 'salesflow_access_token_zomzem'
const USER_KEY = 'salesflow_user_info'
const ACTIVE_ERP_KEY = 'salesflow_active_erp'

export interface ApiResponse<T = any> {
  result: T | null
  success: boolean
  error: string | null
}

export interface PaginatedResult<T> {
  items: T[]
  total: number
}

export class AppApiError extends Error {
  status: number | null
  rawResponse: any

  constructor(message: string, status: number | null = null, rawResponse: any = null) {
    super(message)
    this.name = 'AppApiError'
    this.status = status
    this.rawResponse = rawResponse
  }
}

/**
 * Cấu hình danh sách 2 hệ thống ERP hoạt động độc lập
 */
export const ERP_INSTANCES: Record<ErpSource, { name: string; shortName: string; url: string }> = {
  locnuoc365: {
    name: 'Lọc Nước 365',
    shortName: 'LN365',
    url: import.meta.env.VITE_API_BASE_URL || 'https://locnuoc365.xyz',
  },
  zomzem: {
    name: 'Zomzem',
    shortName: 'Zomzem',
    url: import.meta.env.VITE_ZOMZEM_API_BASE_URL || 'https://zomzem.xyz',
  },
}

/**
 * Địa chỉ máy chủ ERP mặc định
 */
export const API_BASE_URL: string = ERP_INSTANCES.locnuoc365.url
export const ZOMZEM_API_BASE_URL: string = ERP_INSTANCES.zomzem.url

// Tự động dọn dẹp key lưu instance cũ trong localStorage nếu có
try {
  localStorage.removeItem('salesflow_erp_instance')
} catch {
  // ignore
}

/**
 * Lấy hệ thống ERP đang được chọn ('locnuoc365' | 'zomzem')
 */
export const getActiveErp = (): ErpSource => {
  try {
    const saved = localStorage.getItem(ACTIVE_ERP_KEY)
    if (saved === 'zomzem' || saved === 'locnuoc365') {
      return saved
    }
  } catch {
    // ignore
  }
  return 'locnuoc365'
}

/**
 * Lưu hệ thống ERP đang hoạt động và đồng bộ baseURL cho apiClient
 */
export const setActiveErp = (source: ErpSource): void => {
  try {
    localStorage.setItem(ACTIVE_ERP_KEY, source)
  } catch (err) {
    console.error('Không thể lưu hệ thống ERP vào localStorage:', err)
  }
  if (apiClient?.defaults) {
    apiClient.defaults.baseURL = ERP_INSTANCES[source]?.url || API_BASE_URL
  }
}

/**
 * Lấy URL hệ thống ERP đang hoạt động (mặc định theo activeErp)
 */
export const getCurrentInstanceUrl = (source?: ErpSource): string => {
  const target = source || getActiveErp()
  return ERP_INSTANCES[target]?.url || API_BASE_URL
}

/**
 * Đặt URL Backend ERP
 */
export const setApiBaseUrl = (url: string): void => {
  apiClient.defaults.baseURL = url || getCurrentInstanceUrl()
}

/**
 * Lấy token đã lưu theo hệ thống ERP (mặc định theo activeErp)
 */
export const getStoredToken = (source?: ErpSource): string | null => {
  try {
    const target = source || getActiveErp()
    const key = target === 'zomzem' ? TOKEN_KEY_ZOMZEM : TOKEN_KEY
    return localStorage.getItem(key)
  } catch (err) {
    console.error('Không thể đọc token từ localStorage:', err)
    return null
  }
}

/**
 * Lưu token mới theo hệ thống ERP (mặc định theo activeErp)
 */
export const setStoredToken = (token: string | null, source?: ErpSource): void => {
  try {
    const target = source || getActiveErp()
    const key = target === 'zomzem' ? TOKEN_KEY_ZOMZEM : TOKEN_KEY
    if (token) {
      localStorage.setItem(key, token)
    } else {
      localStorage.removeItem(key)
    }
  } catch (err) {
    console.error('Không thể lưu token vào localStorage:', err)
  }
}

/**
 * Lấy thông tin user đã lưu
 */
export const getStoredUser = (): any | null => {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch (err) {
    console.error('Không thể đọc user từ localStorage:', err)
    return null
  }
}

/**
 * Lưu thông tin user vào localStorage
 */
export const setStoredUser = (user: any | null): void => {
  try {
    if (user) {
      // Bảo mật: Tuyệt đối không lưu mật khẩu SIP dạng plain text vào localStorage
      const sanitized = { ...user }
      if (sanitized.sipConfig) {
        const { password: _, ...safeSip } = sanitized.sipConfig
        sanitized.sipConfig = safeSip
      }
      localStorage.setItem(USER_KEY, JSON.stringify(sanitized))
    } else {
      localStorage.removeItem(USER_KEY)
    }
  } catch (err) {
    console.error('Không thể lưu user vào localStorage:', err)
  }
}

/**
 * Xóa toàn bộ token và phiên làm việc (giữ lại lựa chọn hệ thống ACTIVE_ERP_KEY ở màn Login)
 */
export const clearStoredAuth = (): void => {
  try {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(TOKEN_KEY_ZOMZEM)
    localStorage.removeItem(USER_KEY)
  } catch (err) {
    console.error('Không thể xóa auth:', err)
  }
}

/**
 * Tạo Idempotency-Key chuẩn UUID ngẫu nhiên khi chốt đơn
 * Giúp chống tạo trùng lặp đơn hàng trong vòng 24h
 */
export const generateIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sf_${crypto.randomUUID()}`
  }
  return 'sf_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 11)
}

/**
 * Khởi tạo Axios Instance duy nhất kết nối tới hệ thống ERP đang đăng nhập (LocNuoc365 hoặc Zomzem)
 */
const timeout = Number(import.meta.env.VITE_API_TIMEOUT) || 15000

export const apiClient = axios.create({
  baseURL: getCurrentInstanceUrl(),
  timeout,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
})

// Request Interceptor: Tự động điều hướng baseURL & Bearer token theo hệ thống ERP đang chọn
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const activeErp = getActiveErp()
    config.baseURL = ERP_INSTANCES[activeErp].url
    const token = getStoredToken(activeErp)
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error),
)

// Response Interceptor: Chuẩn hóa dữ liệu trả về và xử lý thống nhất lỗi 401 cho hệ thống đang đăng nhập
apiClient.interceptors.response.use(
  (response) => {
    return response.data
  },
  (error: AxiosError<any>) => {
    const status = error.response ? error.response.status : null
    const activeErp = getActiveErp()

    // 401: Token hết hạn hoặc chưa đăng nhập
    if (status === 401) {
      clearStoredAuth()
      window.dispatchEvent(
        new CustomEvent('salesflow:unauthorized', {
          detail: {
            message: `Phiên đăng nhập ${ERP_INSTANCES[activeErp].name} đã hết hạn. Vui lòng đăng nhập lại.`,
          },
        }),
      )
    }

    // Trích xuất thông điệp lỗi tiếng Việt
    let errorMessage = `Lỗi kết nối máy chủ ${ERP_INSTANCES[activeErp].name}, vui lòng thử lại sau.`
    if (error.response?.data?.error) {
      errorMessage = error.response.data.error
    } else if (error.response?.data?.message) {
      errorMessage = error.response.data.message
    } else if (status === 409) {
      errorMessage = 'Yêu cầu chốt đơn đang được hệ thống xử lý hoặc khách hàng đang có đơn chưa hoàn tất.'
    } else if (error.message) {
      errorMessage = error.message
    }

    return Promise.reject(new AppApiError(errorMessage, status, error.response?.data))
  },
)

/**
 * Trả về Axios client kết nối tới hệ thống ERP đang đăng nhập
 */
export const getApiClient = (_source?: ErpSource) => {
  return apiClient
}

export default apiClient
