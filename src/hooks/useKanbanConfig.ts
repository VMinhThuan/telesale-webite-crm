import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../constants/queryKeys'
import kanbanConfigService from '../services/kanbanConfig.service'
import { useAuthStore } from '../store/useAuthStore'
import { ErpSource } from '../types/api'
import {
  DEFAULT_KANBAN_COLUMNS,
  KanbanColumnDef,
  KanbanCustomerAssignment,
  mergeWithDefaultColumns,
} from '../types/kanbanConfig'
import { notify } from '../utils/notify'

/**
 * Hook đọc cấu hình các cột Kanban và danh sách ánh xạ khách hàng từ Cloudflare R2
 */
export function useKanbanConfig() {
  const query = useQuery({
    queryKey: queryKeys.kanbanConfig.config(),
    queryFn: () => kanbanConfigService.getConfig(),
    staleTime: 1000 * 60 * 3, // 3 phút
  })

  const columns = useMemo<KanbanColumnDef[]>(
    () => mergeWithDefaultColumns(query.data?.columns || DEFAULT_KANBAN_COLUMNS),
    [query.data?.columns],
  )

  const customColumns = useMemo<KanbanColumnDef[]>(
    () => columns.filter((c) => !c.isDefault),
    [columns],
  )

  const assignments = useMemo<Record<string, KanbanCustomerAssignment>>(
    () => query.data?.assignments || {},
    [query.data?.assignments],
  )

  return {
    ...query,
    columns,
    customColumns,
    assignments,
  }
}

/**
 * Mutation cho Admin thêm / sửa / sắp xếp / xóa cột Kanban trên R2
 */
export function useSaveKanbanColumnsMutation() {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)

  return useMutation({
    mutationFn: (columns: KanbanColumnDef[]) =>
      kanbanConfigService.saveColumns(
        columns,
        currentUser?.username || currentUser?.name || 'admin',
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.kanbanConfig.config(), saved)
      queryClient.invalidateQueries({ queryKey: queryKeys.kanbanConfig.all })
      notify('Đã lưu cấu hình các cột Kanban thành công!', { type: 'success' })
    },
    onError: (err: any) => {
      console.error('Lỗi khi lưu cột Kanban:', err)
      notify(err.message || 'Không thể lưu cấu hình cột Kanban. Vui lòng thử lại.', {
        type: 'warning',
      })
    },
  })
}

/**
 * Mutation gán 1 khách hàng vào một cột Kanban tùy chỉnh trên R2
 */
export function useAssignKanbanCustomerMutation() {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)

  return useMutation({
    mutationFn: (assignment: Omit<KanbanCustomerAssignment, 'updatedAt'>) =>
      kanbanConfigService.assignCustomer(
        assignment,
        currentUser?.username || currentUser?.name || 'user',
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.kanbanConfig.config(), saved)
      queryClient.invalidateQueries({ queryKey: queryKeys.kanbanConfig.all })
    },
    onError: (err: any) => {
      console.warn('Không thể đồng bộ phân loại cột Kanban lên R2:', err)
    },
  })
}

/**
 * Mutation gỡ ánh xạ cột tùy chỉnh của khách hàng (khi quay về trạng thái mặc định của ERP)
 */
export function useRemoveKanbanAssignmentMutation() {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)

  return useMutation({
    mutationFn: ({ customerId, sourceErp }: { customerId: number; sourceErp: ErpSource }) =>
      kanbanConfigService.removeCustomerAssignment(
        customerId,
        sourceErp,
        currentUser?.username || currentUser?.name || 'user',
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.kanbanConfig.config(), saved)
      queryClient.invalidateQueries({ queryKey: queryKeys.kanbanConfig.all })
    },
    onError: (err: any) => {
      console.warn('Không thể gỡ ánh xạ cột Kanban trên R2:', err)
    },
  })
}
