import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import orderService, {
  AddOrderCommentPayload,
  LuiHuyOrderPayload,
  OrderQueryParams,
  RescheduleOrderPayload,
} from '../services/order.service'
import { ApiPaginatedResult, ErpSource, OrderDto } from '../types/api'
import dayjs from '../lib/dayjs'
import { queryKeys } from '../constants/queryKeys'
import { customerScopeKey, mergeOrderPages, UserScope } from '../utils/customerScope'
import { notify } from '../utils/notify'
import { DashboardScope } from '../utils/dashboardScope'
import { countCompletedOrders } from '../utils/orderStats'
import { ordersToCreatedLeads } from '../utils/orderLeads'
import { orderLogRange } from '../utils/orderReason'

// Giữ lại alias query key để đảm bảo tương thích ngược 100% với các component cũ
export const ORDERS_LIST_QUERY_KEY = queryKeys.orders.lists()
export const BRANCH_SLOTS_QUERY_KEY = queryKeys.orders.all

/**
 * Hook truy vấn danh sách đơn hàng theo ngày hẹn kèm phân trang và tìm kiếm
 * Sử dụng placeholderData: keepPreviousData giúp chuyển trang và lọc mượt mà, không giật lag
 */
/** Mọi đơn khớp bộ lọc của một tập nhân sự lớn: tải không kèm user_id rồi lọc theo người chốt (nvkd_id) */
async function fetchOrdersAmong(
  params: OrderQueryParams,
  userIds: number[],
): Promise<ApiPaginatedResult<OrderDto>> {
  const allowed = new Set(userIds.map(String))
  const today = dayjs().format('YYYY-MM-DD')
  const orders = await orderService.getAllOrdersInRange({
    from_date: params.from_date || today,
    to_date: params.to_date || params.from_date || today,
    branch_id: params.branch_id,
    search: params.search,
    status: params.status,
  })
  const items = orders.filter((o) => allowed.has(String(o.nvkd_id)))
  return { items, total: items.length }
}

/**
 * Tải 1 trang đơn hàng theo phạm vi nhân sự. Phạm vi "members" (trưởng nhóm xem cả nhóm) gọi song song
 * từng thành viên, mỗi người lấy từ đầu tới hết trang đang xem rồi gộp theo lịch hẹn.
 */
export async function fetchScopedOrders(
  params: OrderQueryParams,
  scope: UserScope,
): Promise<ApiPaginatedResult<OrderDto> & { skippedMembers?: number }> {
  if (scope.mode === 'all') return orderService.getOrders(params)
  if (scope.mode === 'user') return orderService.getOrders({ ...params, user_id: scope.userId })

  if (scope.mode === 'among') {
    const all = await fetchOrdersAmong(params, scope.userIds)
    return mergeOrderPages([all], params.page || 1, params.page_size || 10)
  }

  const page = params.page || 1
  const pageSize = params.page_size || 10
  const results = await Promise.allSettled(
    scope.userIds.map((userId) =>
      orderService.getOrders({ ...params, user_id: userId, page: 1, page_size: page * pageSize }),
    ),
  )
  const ok = results.filter(
    (r): r is PromiseFulfilledResult<ApiPaginatedResult<OrderDto>> => r.status === 'fulfilled',
  )
  // Mọi thành viên đều lỗi (VD 403 hết) → báo lỗi; chỉ vài người lỗi → vẫn hiện số còn lại
  if (ok.length === 0 && results.length > 0) {
    throw (results[0] as PromiseRejectedResult).reason
  }
  return {
    ...mergeOrderPages(ok.map((r) => r.value), page, pageSize),
    skippedMembers: results.length - ok.length,
  }
}

export const scopedOrdersKey = (params: OrderQueryParams, scope: UserScope) =>
  [...queryKeys.orders.lists(), 'scoped', params, customerScopeKey(scope)] as const

export function useScopedOrdersList(params: OrderQueryParams, scope: UserScope) {
  // Tập nhân sự lớn: giữ cả danh sách trong cache, chuyển trang chỉ cắt lại chứ không tải lại
  const among = scope.mode === 'among' ? scope : null
  return useQuery<ApiPaginatedResult<OrderDto> & { skippedMembers?: number }>({
    queryKey: scopedOrdersKey(among ? { ...params, page: undefined, page_size: undefined } : params, scope),
    queryFn: () => (among ? fetchOrdersAmong(params, among.userIds) : fetchScopedOrders(params, scope)),
    select: among
      ? (all) => mergeOrderPages([all], params.page || 1, params.page_size || 10)
      : undefined,
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 2,
    retry: (count, err: any) => (err?.response?.status === 403 ? false : count < 1),
  })
}

export function useOrdersList(params?: OrderQueryParams) {
  return useQuery({
    queryKey: queryKeys.orders.list(params),
    queryFn: () => orderService.getOrders(params),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 2, // 2 phút
  })
}

/**
 * Hook tính toán tổng doanh số đơn hàng thực tế (API 12 gộp)
 * Tận dụng thuộc tính select của TanStack Query để đạt Structural Sharing:
 * Chỉ trigger re-render khi tổng số tiền doanh số THỰC SỰ thay đổi!
 */
export function useOrdersTotalRevenue(params?: OrderQueryParams) {
  return useQuery({
    queryKey: queryKeys.orders.list(params),
    queryFn: () => orderService.getOrders(params),
    select: (data) => {
      if (!data?.items) return 0
      return data.items
        .filter(
          (order) =>
            !['huy', 'tra_ve', 'lui', 'sai_may', 'dang_hen_lai'].includes(order.status),
        )
        .reduce((sum, order) => sum + (Number(order.doanh_so) || 0), 0)
    },
    staleTime: 1000 * 60 * 2,
  })
}

/**
 * Hook truy vấn danh sách slot hẹn theo chi nhánh và nguồn ERP
 */
export function useBranchSlots(
  branchId = 3,
  fromDate?: string,
  toDate?: string,
  options?: { enabled?: boolean; source_erp?: ErpSource },
) {
  return useQuery({
    queryKey: queryKeys.orders.slots(branchId, fromDate, toDate, options?.source_erp),
    queryFn: () => orderService.getBranchSlots(branchId, fromDate, toDate, options?.source_erp),
    staleTime: 1000 * 60 * 5, // 5 phút
    enabled: options?.enabled ?? true,
  })
}

/**
 * Mutation đổi lịch hẹn đơn hàng
 */
export function useRescheduleOrderMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      orderId,
      payload,
      source_erp,
    }: {
      orderId: number
      payload: RescheduleOrderPayload
      source_erp?: ErpSource
    }) => orderService.rescheduleOrder(orderId, payload, source_erp),

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.lists() })
      notify('Đổi lịch hẹn đơn hàng thành công!')
    },

    onError: (err: any) => {
      notify(err.message || 'Lỗi khi đổi lịch hẹn. Vui lòng thử lại.')
    },
  })
}

/**
 * Mutation xử lý đơn trả về, lùi, hoặc hủy đơn
 * Áp dụng Optimistic Update: Cập nhật trạng thái hiển thị ngay lập tức (0ms),
 * tự động khôi phục nếu phát sinh lỗi mạng (Zero Latency UI)
 */
export function useLuiHuyOrderMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      orderId,
      payload,
      source_erp,
    }: {
      orderId: number
      payload: LuiHuyOrderPayload
      source_erp?: ErpSource
    }) => orderService.luiHuyOrder(orderId, payload, source_erp),

    onMutate: async ({ orderId, payload, source_erp }) => {
      // 1. Hủy các query đang fetch dở cho orders để tránh ghi đè dữ liệu lạc quan
      await queryClient.cancelQueries({ queryKey: queryKeys.orders.lists() })

      // 2. Lưu snapshot các query orders hiện tại
      const previousQueries = queryClient.getQueriesData<ApiPaginatedResult<OrderDto>>({
        queryKey: queryKeys.orders.lists(),
      })

      const statusText =
        payload.type === 'tra_ve'
          ? 'Trả về'
          : payload.type === 'huy'
            ? 'Đã hủy'
            : payload.type === 'lui'
              ? 'Lùi lịch'
              : 'Đang xử lý'

      // 3. Cập nhật lạc quan trạng thái trên UI
      queryClient.setQueriesData<ApiPaginatedResult<OrderDto>>(
        { queryKey: queryKeys.orders.lists() },
        (old) => {
          if (!old || !old.items) return old
          return {
            ...old,
            items: old.items.map((ord) =>
              ord.order_id === orderId && (!source_erp || ord.source_erp === source_erp)
                ? {
                  ...ord,
                  status: statusText,
                  trang_thai: statusText,
                }
                : ord,
            ),
          }
        },
      )

      return { previousQueries }
    },

    onError: (err: any, _variables, context) => {
      // Hoàn tác dữ liệu cũ nếu server trả về lỗi
      if (context?.previousQueries) {
        context.previousQueries.forEach(([key, data]) => {
          queryClient.setQueryData(key, data)
        })
      }
      notify(err.message || 'Lỗi khi cập nhật trạng thái đơn. Đã hoàn tác.')
    },

    onSuccess: (_, variables) => {
      const text =
        variables.payload.type === 'tra_ve'
          ? 'Đã chuyển đơn sang trạng thái trả về'
          : variables.payload.type === 'huy'
            ? 'Đã hủy đơn hàng'
            : 'Đã cập nhật trạng thái đơn hàng'
      notify(text)
    },

    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.lists() })
    },
  })
}

/**
 * Mutation xác nhận lịch hẹn với khách hàng
 * Áp dụng Optimistic Update: Đổi cờ sale_checked sang true ngay tức thì (0ms),
 * tự động khôi phục nếu máy chủ báo lỗi (Zero Latency UI)
 */
export function useConfirmOrderMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (param: number | { orderId: number; source_erp?: ErpSource }) => {
      const orderId = typeof param === 'number' ? param : param.orderId
      const source_erp = typeof param === 'number' ? undefined : param.source_erp
      return orderService.confirmOrder(orderId, source_erp)
    },

    onMutate: async (param: number | { orderId: number; source_erp?: ErpSource }) => {
      const targetId = typeof param === 'number' ? param : param.orderId
      const targetSource = typeof param === 'number' ? undefined : param.source_erp

      // 1. Hủy các query đang fetch dở cho orders để không ghi đè dữ liệu lạc quan
      await queryClient.cancelQueries({ queryKey: queryKeys.orders.lists() })

      // 2. Lưu snapshot các cache hiện tại để rollback nếu phát sinh lỗi
      const previousQueries = queryClient.getQueriesData<ApiPaginatedResult<OrderDto>>({
        queryKey: queryKeys.orders.lists(),
      })

      // 3. Cập nhật lạc quan trên toàn bộ cache danh sách đơn hàng
      queryClient.setQueriesData<ApiPaginatedResult<OrderDto>>(
        { queryKey: queryKeys.orders.lists() },
        (old) => {
          if (!old || !old.items) return old
          return {
            ...old,
            items: old.items.map((ord) =>
              ord.order_id === targetId && (!targetSource || ord.source_erp === targetSource)
                ? {
                  ...ord,
                  sale_checked: true,
                  status: 'Đã xác nhận',
                  trang_thai: 'Đã xác nhận',
                }
                : ord,
            ),
          }
        },
      )

      return { previousQueries }
    },

    onError: (err: any, _param, context) => {
      // Rollback về trạng thái cũ nếu lỗi
      if (context?.previousQueries) {
        context.previousQueries.forEach(([key, data]) => {
          queryClient.setQueryData(key, data)
        })
      }
      notify(err.message || 'Lỗi khi xác nhận lịch hẹn. Đã hoàn tác.')
    },

    onSuccess: () => {
      notify('Đã xác nhận lịch hẹn với khách hàng thành công!')
    },

    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.lists() })
    },
  })
}

/**
 * Mutation thêm ghi chú / bình luận vào đơn hàng
 */
export function useAddOrderCommentMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      orderId,
      payload,
      source_erp,
    }: {
      orderId: number
      payload: AddOrderCommentPayload
      source_erp?: ErpSource
    }) => orderService.addComment(orderId, payload, source_erp),

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.lists() })
      notify('Đã thêm ghi chú vào đơn hàng thành công!')
    },

    onError: (err: any) => {
      notify(err.message || 'Lỗi khi thêm ghi chú. Vui lòng thử lại.')
    },
  })
}

/**
 * Tải đơn (API 11b) theo phạm vi Tổng quan để app tự thống kê "Đơn phát sinh".
 * self/sum: không gửi user_id (ERP tự giới hạn theo quyền), sum lọc tiếp theo nhân viên chốt đơn.
 */
export async function fetchOrdersForDashboardScope(
  range: { from_date: string; to_date: string },
  scope: DashboardScope,
): Promise<OrderDto[]> {
  const orders = await orderService.getAllOrdersInRange({
    ...range,
    user_id: scope.mode === 'user' ? scope.userId : undefined,
  })
  if (scope.mode === 'sum' && scope.allowedIds) {
    const allowed = new Set(scope.allowedIds.map(String))
    return orders.filter((o) => allowed.has(String(o.nvkd_id)))
  }
  return orders
}

/** Đơn phát sinh (= đơn có status hoan_thanh) của Tổng quan theo khoảng ngày + phạm vi xem */
export function useCompletedOrderCount(
  range: { from_date: string; to_date: string },
  scope: DashboardScope,
) {
  return useQuery({
    queryKey: [...queryKeys.orders.lists(), 'completed-count', range, scope],
    queryFn: async () => countCompletedOrders(await fetchOrdersForDashboardScope(range, scope)),
    staleTime: 1000 * 60 * 2,
    retry: (count, err: any) => (err?.response?.status === 403 ? false : count < 1),
  })
}

/** Toàn bộ đơn trong khoảng ngày (dùng cho Báo cáo: gom theo nhân viên) */
export function useAllOrdersInRange(range: { from_date: string; to_date: string; user_id?: number }) {
  return useQuery({
    queryKey: [...queryKeys.orders.lists(), 'all-in-range', range],
    queryFn: () => orderService.getAllOrdersInRange(range),
    staleTime: 1000 * 60 * 2,
  })
}

export interface OrderCreatedLeadsParams {
  from_date: string
  to_date: string
  branch_id?: number
  search?: string
}

/** Tải mọi đơn trong khoảng ngày theo phạm vi nhân sự (trưởng nhóm: gọi từng thành viên rồi gộp) */
async function fetchAllOrdersForScope(
  params: OrderCreatedLeadsParams,
  scope: UserScope,
): Promise<OrderDto[]> {
  if (scope.mode === 'all') return orderService.getAllOrdersInRange(params)
  if (scope.mode === 'user') {
    return orderService.getAllOrdersInRange({ ...params, user_id: scope.userId })
  }
  if (scope.mode === 'among') {
    const allowed = new Set(scope.userIds.map(String))
    return (await orderService.getAllOrdersInRange(params)).filter((o) => allowed.has(String(o.nvkd_id)))
  }
  const results = await Promise.allSettled(
    scope.userIds.map((user_id) => orderService.getAllOrdersInRange({ ...params, user_id })),
  )
  const ok = results.filter((r): r is PromiseFulfilledResult<OrderDto[]> => r.status === 'fulfilled')
  if (ok.length === 0 && results.length > 0) throw (results[0] as PromiseRejectedResult).reason
  return ok.flatMap((r) => r.value)
}

/**
 * Khách cho cột "Đã tạo đơn" (Khách tiềm năng). API 19a không trả care_status = closed
 * nên lấy theo customer_id của đơn hàng (API 11b), trừ đơn hoàn thành.
 */
export function useOrderCreatedLeads(params: OrderCreatedLeadsParams, scope: UserScope) {
  return useQuery({
    queryKey: [...queryKeys.orders.lists(), 'created-leads', params, customerScopeKey(scope)],
    queryFn: async () =>
      ordersToCreatedLeads(await fetchAllOrdersForScope(params, scope), params.branch_id),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 2,
    retry: (count, err: any) => (err?.response?.status === 403 ? false : count < 1),
  })
}

/** Nhật ký lùi / hủy / trả về (API 11c) quanh ngày hẹn của đơn, dùng để hiện lý do */
export function useOrderLuiHuyLogs(order: OrderDto, enabled: boolean) {
  const range = orderLogRange(order)
  return useQuery({
    queryKey: [...queryKeys.orders.lists(), 'lui-huy-logs', range, order.source_erp],
    queryFn: () => orderService.getLuiHuyLogs(range, order.source_erp),
    enabled,
    staleTime: 1000 * 60 * 2,
    retry: (count, err: any) => (err?.response?.status === 403 ? false : count < 1),
  })
}
