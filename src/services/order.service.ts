import { API_ENDPOINTS } from '../constants/apiEndpoints'
import {
  ApiPaginatedResult,
  BranchSlotDto,
  ErpSource,
  OrderDto,
  OrderLuiHuyLogDto,
} from '../types/api'
import apiClient, { getActiveErp, getApiClient } from './apiClient'

export interface OrderQueryParams {
  from_date?: string
  to_date?: string
  status?: string
  search?: string
  page?: number
  page_size?: number
  user_id?: number
  branch_id?: number
  source_erp?: ErpSource | 'all'
}

export interface RescheduleOrderPayload {
  ngay_hen_khach: string
  gio_hen_khach?: string
  slot_id?: number
  branch_id?: number
}

export interface LuiHuyOrderPayload {
  type: 'tra_ve' | 'lui' | 'huy' | 'dang_hen_lai' | 'sai_may'
  tra_ve_note?: string
  huy_note?: string
  gio_hen_lui?: string
  comment?: string
}

export interface AddOrderCommentPayload {
  content: string
  parent_id?: number
}

export const orderService = {
  /**
   * Helper tải đơn hàng từ 1 instance ERP cụ thể và gắn nhãn source_erp
   */
  async _fetchOrdersSingle(
    client: typeof apiClient,
    payload: Record<string, any>,
    source_erp: ErpSource,
  ): Promise<ApiPaginatedResult<OrderDto>> {
    try {
      const response = await client.post<any, { result: ApiPaginatedResult<OrderDto> }>(
        API_ENDPOINTS.ORDERS,
        payload,
      )
      const res = response?.result || response || { items: [], total: 0 }
      const items: OrderDto[] = (res.items || []).map((o: any) => ({
        ...o,
        source_erp,
      }))
      return {
        items,
        total: typeof res.total === 'number' ? res.total : items.length,
      }
    } catch (err) {
      // Khi lọc theo nhân sự phải báo lỗi (VD 403 ngoài phạm vi) thay vì hiện danh sách trống gây hiểu nhầm
      if (payload.user_id) throw err
      console.warn(`[Multi-ERP] Lỗi tải đơn hàng từ ${source_erp}:`, err)
      return { items: [], total: 0 }
    }
  },

  /**
   * Lấy danh sách đơn hàng theo ngày hẹn từ hệ thống ERP đang đăng nhập (phân trang server-side chuẩn xác)
   */
  async getOrders(params?: OrderQueryParams): Promise<ApiPaginatedResult<OrderDto>> {
    const page = params?.page || 1
    const pageSize = params?.page_size || 10
    const activeErp = getActiveErp()

    const payload: Record<string, any> = {
      start: (page - 1) * pageSize,
      length: pageSize,
    }
    if (params?.from_date) payload.from_date = params.from_date
    if (params?.to_date) payload.to_date = params.to_date
    if (params?.status && params.status !== 'all') payload.status = params.status
    if (params?.search) payload.search = params.search
    if (params?.branch_id !== undefined) payload.branch_id = params.branch_id
    // Chỉ quản lý / admin: xem đơn của 1 nhân sự (ERP trả 403 nếu ngoài phạm vi)
    if (params?.user_id) payload.user_id = params.user_id

    return this._fetchOrdersSingle(apiClient, payload, activeErp)
  },

  /**
   * Tải TOÀN BỘ đơn trong khoảng ngày hẹn (tự lặp trang, mỗi lần tối đa 1000 dòng) để app tự thống kê
   */
  async getAllOrdersInRange(range: {
    from_date: string
    to_date: string
    user_id?: number
    branch_id?: number
    search?: string
    status?: string
  }): Promise<OrderDto[]> {
    const PAGE = 1000
    const MAX_PAGES = 20
    const all: OrderDto[] = []
    const activeErp = getActiveErp()
    for (let i = 0; i < MAX_PAGES; i++) {
      const payload: Record<string, any> = {
        start: i * PAGE,
        length: PAGE,
        from_date: range.from_date,
        to_date: range.to_date,
      }
      if (range.user_id) payload.user_id = range.user_id
      if (range.branch_id !== undefined) payload.branch_id = range.branch_id
      if (range.search) payload.search = range.search
      if (range.status && range.status !== 'all') payload.status = range.status
      const res = await this._fetchOrdersSingle(apiClient, payload, activeErp)
      all.push(...res.items)
      if (res.items.length < PAGE || all.length >= res.total) break
    }
    return all
  },

  /**
   * Nhật ký lùi / hủy / trả về kèm lý do (API 11c), tự lặp trang trong khoảng ngày (tối đa 31 ngày)
   */
  async getLuiHuyLogs(
    range: { from_date: string; to_date: string },
    source_erp?: ErpSource,
  ): Promise<OrderLuiHuyLogDto[]> {
    const PAGE = 1000
    const MAX_PAGES = 20
    const client = getApiClient(source_erp || getActiveErp())
    const all: OrderLuiHuyLogDto[] = []
    for (let i = 0; i < MAX_PAGES; i++) {
      const response = await client.post<any, any>(API_ENDPOINTS.ORDER_LOGS_LUI_HUY, {
        ...range,
        start: i * PAGE,
        length: PAGE,
      })
      const res = response?.result || response
      const items: OrderLuiHuyLogDto[] = res?.items || []
      all.push(...items)
      if (items.length < PAGE || all.length >= (res?.total ?? 0)) break
    }
    return all
  },

  /**
   * Lấy danh sách slot hẹn theo chi nhánh và khoảng ngày từ ERP đang đăng nhập
   */
  async getBranchSlots(
    branchId = 3,
    fromDate?: string,
    toDate?: string,
    source_erp?: ErpSource,
  ): Promise<BranchSlotDto[]> {
    const query = new URLSearchParams()
    query.set('branch_id', String(branchId))
    if (fromDate) query.set('date_from', fromDate)
    if (toDate) query.set('date_to', toDate)

    const targetErp = source_erp || getActiveErp()
    const client = getApiClient(targetErp)
    try {
      const response = await client.get<any, { result: any }>(
        `${API_ENDPOINTS.BRANCH_SLOTS}?${query.toString()}`,
      )

      const result = response.result
      let items: BranchSlotDto[] = []
      if (Array.isArray(result)) {
        items = result
      } else if (Array.isArray(result?.items)) {
        items = result.items
      }

      return items.map((slot) => ({
        ...slot,
        source_erp: targetErp,
      }))
    } catch (err) {
      console.warn(`[ERP:${targetErp}] Lỗi lấy slots từ chi nhánh #${branchId}:`, err)
      return []
    }
  },

  /**
   * Đổi lịch hẹn đơn hàng trên đúng hệ thống ERP
   */
  async rescheduleOrder(
    orderId: number,
    payload: RescheduleOrderPayload,
    source_erp?: ErpSource,
  ): Promise<any> {
    const client = getApiClient(source_erp)
    return client.post(API_ENDPOINTS.ORDER_RESCHEDULE(orderId), payload)
  },

  /**
   * Thêm bình luận / ghi chú vào đơn hàng trên đúng hệ thống ERP
   */
  async addComment(
    orderId: number,
    payload: AddOrderCommentPayload,
    source_erp?: ErpSource,
  ): Promise<any> {
    const client = getApiClient(source_erp)
    return client.post(API_ENDPOINTS.ORDER_COMMENTS(orderId), payload)
  },

  /**
   * Trả về, lùi, hoặc hủy đơn hàng trên đúng hệ thống ERP
   */
  async luiHuyOrder(
    orderId: number,
    payload: LuiHuyOrderPayload,
    source_erp?: ErpSource,
  ): Promise<any> {
    const client = getApiClient(source_erp)
    return client.post(API_ENDPOINTS.ORDER_LUI_HUY(orderId), payload)
  },

  /**
   * Xác nhận lịch hẹn với khách hàng trên đúng hệ thống ERP
   */
  async confirmOrder(orderId: number, source_erp?: ErpSource): Promise<any> {
    const client = getApiClient(source_erp)
    return client.post(API_ENDPOINTS.ORDER_UPDATE_CHECKED, {
      order_id: orderId,
      sale_checked: 1,
    })
  },
}

export default orderService
