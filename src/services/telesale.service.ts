import { API_ENDPOINTS } from '../constants/apiEndpoints'
import {
  ApiPaginatedResult,
  AttendanceDto,
  CallLogDto,
  CampaignDto,
  CampaignsResponse,
  DailyResultDto,
  DialCallResponse,
  ErpSource,
  NextCustomerDto,
  SaveCallResultPayload,
  SaveCallResultResponse,
} from '../types/api'
import apiClient, { AppApiError, generateIdempotencyKey, getActiveErp, getApiClient } from './apiClient'
import customBranchConfigService from './customBranchConfig.service'

export interface GetNextCustomerPayload {
  campaign_id: number
  call_mode?: 'kho_ca_nhan' | 'chien_dich'
  board_type?: 'new' | 'existing'
  selected_files?: number[]
}

export interface DialCallPayload {
  customer_id: number
  member_id?: number
}

export interface CallLogsPayload {
  from_date?: string
  to_date?: string
  start?: number
  length?: number
  user_id?: number
}

export interface AttendancePayload {
  from_date?: string
  to_date?: string
  start?: number
  length?: number
  user_id?: number
}

export const telesaleService = {
  /**
   * Helper trích xuất 1 DailyResultDto từ response
   */
  _extractDailyResult(result: any, source_erp?: ErpSource): DailyResultDto | null {
    if (!result) return null
    let item: any = null
    if (Array.isArray(result.items)) {
      item = result.items[0] || null
    } else if (Array.isArray(result)) {
      item = result[0] || null
    } else if (typeof result === 'object' && ('tong_total_call' in result || 'user_id' in result)) {
      item = result
    }
    if (item && source_erp) {
      return { ...item, source_erp }
    }
    return item
  },

  /**
   * Helper trích xuất mảng DailyResultDto từ response
   */
  _extractDailyResultsList(result: any, source_erp?: ErpSource): DailyResultDto[] {
    if (!result) return []
    let list: any[] = []
    if (Array.isArray(result.items)) {
      list = result.items
    } else if (Array.isArray(result)) {
      list = result
    } else if (typeof result === 'object' && ('tong_total_call' in result || 'user_id' in result)) {
      list = [result]
    }
    if (source_erp) {
      return list.map((i) => ({ ...i, source_erp }))
    }
    return list
  },

  /**
   * Lấy danh sách chiến dịch đang hoạt động từ hệ thống ERP đang đăng nhập
   * và tự động gộp các chi nhánh bổ sung do Admin cấu hình thuộc đúng hệ thống đó
   */
  async getCampaigns(): Promise<CampaignsResponse> {
    const activeErp = getActiveErp()
    const [erpSettled, customConfigSettled] = await Promise.allSettled([
      apiClient.get<any, { result: CampaignsResponse }>(API_ENDPOINTS.CAMPAIGNS),
      customBranchConfigService.getConfig(),
    ])

    let items: CampaignDto[] = []
    if (erpSettled.status === 'fulfilled') {
      const raw = erpSettled.value?.result || erpSettled.value
      const list = Array.isArray(raw) ? raw : raw?.items || []
      items = list.map((c: any) => ({
        ...c,
        source_erp: activeErp,
        is_custom: false,
      }))
    } else {
      console.warn(`[ERP:${activeErp}] Lỗi lấy danh sách chiến dịch:`, erpSettled.reason)
    }

    // Gộp các chi nhánh bổ sung của Admin thuộc đúng hệ thống ERP đang hoạt động (is_active: true)
    if (customConfigSettled.status === 'fulfilled' && customConfigSettled.value?.branches) {
      const customBranches = customConfigSettled.value.branches
      customBranches
        .filter((b) => b.is_active && (b.source_erp || 'locnuoc365') === activeErp)
        .forEach((b) => {
          const isExist = items.some((c) => Number(c.branch_id) === Number(b.branch_id))
          if (!isExist) {
            items.push({
              campaign_id: b.campaign_id ? Number(b.campaign_id) : Number(b.branch_id),
              name: b.name || b.branch_name,
              branch_id: Number(b.branch_id),
              branch_name: b.branch_name,
              source_erp: activeErp,
              is_custom: true,
            })
          }
        })
    }

    return {
      items,
      total: items.length,
    }
  },

  /**
   * Lấy thông tin khách hàng tiếp theo để quay số gọi từ hệ thống ERP tương ứng
   */
  async getNextCustomer(payload: GetNextCustomerPayload, source_erp?: ErpSource): Promise<NextCustomerDto> {
    const client = getApiClient(source_erp)
    const response = await client.post<any, any>(
      API_ENDPOINTS.CUSTOMER_NEXT,
      payload,
    )

    // Nếu Backend phản hồi thất bại hoặc chứa thông điệp lỗi (kể cả khi HTTP status 200)
    if (response && response.success === false) {
      const errMsg = response.error || response.message || 'Không có khách hàng nào để gọi'
      throw new AppApiError(errMsg, 200, response)
    }

    const res = response?.result !== undefined && response?.result !== null ? response.result : response

    // Nếu dữ liệu khách hàng không tồn tại hoặc không hợp lệ
    if (!res || (typeof res === 'object' && !res.customer_id && !res.customer_name)) {
      const errMsg = response?.error || response?.message || 'Không có khách hàng nào để gọi'
      throw new AppApiError(errMsg, 200, response)
    }

    if (res && typeof res === 'object') {
      res.source_erp = source_erp || getActiveErp()
    }
    return res
  },

  /**
   * Lấy đầu số kỹ thuật và kích hoạt cuộc gọi tới khách hàng
   */
  async dialCall(payload: DialCallPayload, source_erp?: ErpSource): Promise<DialCallResponse> {
    const client = getApiClient(source_erp)
    const response = await client.post<any, { result: DialCallResponse }>(
      API_ENDPOINTS.CALLS_DIAL,
      payload,
    )
    return response.result || response
  },

  /**
   * Ghi nhận kết quả cuộc gọi và tự động lên đơn nếu chốt thành công lên đúng hệ thống ERP
   */
  async saveCallResult(
    customerId: number,
    payload: SaveCallResultPayload,
    customIdempotencyKey?: string,
    source_erp?: ErpSource,
  ): Promise<SaveCallResultResponse> {
    const { idempotencyKey: payloadKey, ...bodyPayload } = payload
    const key = customIdempotencyKey || payloadKey || generateIdempotencyKey()

    const headers: Record<string, string> = {}
    if (payload.result === 'closed') {
      headers['Idempotency-Key'] = key
    }

    const client = getApiClient(source_erp)
    const response = await client.post<any, { result: SaveCallResultResponse }>(
      API_ENDPOINTS.SAVE_CALL_RESULT(customerId),
      bodyPayload,
      { headers },
    )
    return response.result || response
  },

  /**
   * Lấy thống kê hiệu suất đàm thoại trong ngày hoặc khoảng ngày từ hệ thống ERP đang đăng nhập
   */
  async getDailyResults(
    date?: string | { from_date?: string; to_date?: string; user_id?: number },
    _source_erp: ErpSource | 'all' = 'all',
  ): Promise<DailyResultDto | null> {
    const payload: Record<string, any> = {}
    if (typeof date === 'string') {
      payload.from_date = date
      payload.to_date = date
    } else if (date && typeof date === 'object') {
      if (date.from_date) payload.from_date = date.from_date
      if (date.to_date) payload.to_date = date.to_date
      // Chỉ quản lý / admin: xem số liệu của 1 nhân sự (ERP trả 403 nếu ngoài phạm vi)
      if (date.user_id) payload.user_id = date.user_id
    }

    const activeErp = getActiveErp()
    const response = await apiClient.post<any, any>(API_ENDPOINTS.DAILY_RESULTS, payload)
    return this._extractDailyResult(response.result || response, activeErp)
  },

  /**
   * Lấy danh sách hiệu suất theo khoảng thời gian hoặc theo danh sách nhân viên (API 10b: POST /api/telesale/daily-results)
   */
  async getDailyResultsList(
    payload?: {
      from_date?: string
      to_date?: string
      user_id?: number
      start?: number
      length?: number
    },
    _source_erp: ErpSource | 'all' = 'all',
  ): Promise<DailyResultDto[]> {
    const activeErp = getActiveErp()
    // API 10b mặc định chỉ trả 50 dòng: xin tối đa 1000 để quản lý / admin thấy đủ nhân viên
    const response = await apiClient.post<any, any>(API_ENDPOINTS.DAILY_RESULTS, {
      start: 0,
      length: 1000,
      ...(payload || {}),
    })
    return this._extractDailyResultsList(response.result || response, activeErp)
  },

  /**
   * Helper nạp lịch sử cuộc gọi từ 1 server đơn lẻ
   */
  async _fetchCallLogsSingle(
    client: any,
    payload?: CallLogsPayload,
    source_erp?: ErpSource,
  ): Promise<ApiPaginatedResult<CallLogDto>> {
    try {
      const response: any = await (client as any).post(
        API_ENDPOINTS.CALL_LOGS,
        payload || { start: 0, length: 50 },
      )
      const result = response?.result !== undefined ? response.result : response
      let items: CallLogDto[] = []
      let total = 0
      if (Array.isArray(result)) {
        items = result
        total = result.length
      } else {
        const rawItems = result?.items || result?.data || []
        items = Array.isArray(rawItems) ? rawItems : []
        total =
          result?.total ??
          result?.recordsTotal ??
          result?.count ??
          items.length
      }
      return {
        items: items.map((item) => ({ ...item, source_erp })),
        total: typeof total === 'number' ? total : 0,
      }
    } catch (err) {
      console.warn(`[getCallLogs] Lỗi lấy lịch sử cuộc gọi từ ${source_erp}:`, err)
      return { items: [], total: 0 }
    }
  },

  /**
   * Lấy lịch sử cuộc gọi telesale từ hệ thống ERP đang đăng nhập (API 10a: POST /api/telesale/call-logs)
   */
  async getCallLogs(
    payload?: CallLogsPayload,
    _source_erp: ErpSource | 'all' = 'all',
  ): Promise<ApiPaginatedResult<CallLogDto>> {
    const activeErp = getActiveErp()
    return this._fetchCallLogsSingle(apiClient, payload, activeErp)
  },

  /**
   * Lấy dữ liệu chấm công nhân sự (API 09: POST /api/telesale/attendance)
   */
  async getAttendance(payload?: AttendancePayload): Promise<ApiPaginatedResult<AttendanceDto>> {
    const response = await apiClient.post<any, any>(
      API_ENDPOINTS.ATTENDANCE,
      payload || { start: 0, length: 50 },
    )
    const result = response?.result !== undefined ? response.result : response
    if (Array.isArray(result)) {
      return { items: result, total: result.length }
    }
    const items = result?.items || result?.data || []
    const total =
      result?.total ??
      result?.recordsTotal ??
      result?.count ??
      (Array.isArray(items) ? items.length : 0)
    return {
      items: Array.isArray(items) ? items : [],
      total: typeof total === 'number' ? total : 0,
    }
  },
}

export default telesaleService
