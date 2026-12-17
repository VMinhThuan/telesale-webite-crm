import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../constants/queryKeys'
import customBranchConfigService from '../services/customBranchConfig.service'
import { CustomBranchConfigFile, PinnedBranchInfo } from '../types/customBranchConfig'
import { useAuthStore } from '../store/useAuthStore'
import { notify } from '../utils/notify'

/**
 * Hook truy vấn danh sách chi nhánh bổ sung từ Cloudflare R2
 */
export function useCustomBranchConfig() {
  return useQuery({
    queryKey: queryKeys.customBranchConfig.config(),
    queryFn: () => customBranchConfigService.getConfig(),
    staleTime: 1000 * 60 * 5, // 5 phút cache
  })
}

/**
 * Mutation lưu cấu hình chi nhánh bổ sung lên Cloudflare R2
 */
export function useSaveCustomBranchConfigMutation() {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)

  return useMutation({
    mutationFn: (config: CustomBranchConfigFile) =>
      customBranchConfigService.saveConfig(
        config,
        currentUser?.username || currentUser?.name || 'admin',
      ),
    onSuccess: (savedConfig) => {
      queryClient.setQueryData(queryKeys.customBranchConfig.config(), savedConfig)
      queryClient.invalidateQueries({ queryKey: queryKeys.customBranchConfig.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.telesale.campaigns() })
      notify('Đã cập nhật danh sách chi nhánh bổ sung thành công!', { type: 'success' })
    },
    onError: (err: any) => {
      console.error('Lỗi khi lưu cấu hình chi nhánh:', err)
      notify(err.message || 'Không thể lưu cấu hình chi nhánh. Vui lòng thử lại.', {
        type: 'warning',
      })
    },
  })
}

/**
 * Mutation: admin ghim / bỏ ghim chi nhánh hiển thị đầu tiên trong Telesale (áp dụng cho mọi người dùng của ERP đó)
 */
export function useSavePinnedBranchMutation() {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)

  return useMutation({
    mutationFn: ({
      erp,
      branchKey,
      info,
    }: {
      erp: string
      branchKey: string | null
      info?: PinnedBranchInfo
    }) =>
      customBranchConfigService.savePinnedBranch(
        erp,
        branchKey,
        currentUser?.username || currentUser?.name || 'admin',
        info,
      ),
    onSuccess: (savedConfig, vars) => {
      queryClient.setQueryData(queryKeys.customBranchConfig.config(), savedConfig)
      queryClient.invalidateQueries({ queryKey: queryKeys.customBranchConfig.all })
      notify(
        vars.branchKey
          ? 'Đã ghim chi nhánh: mọi người dùng sẽ thấy chi nhánh này đầu tiên khi vào Telesale.'
          : 'Đã bỏ ghim chi nhánh.',
        { type: 'success' },
      )
    },
    onError: (err: any) => {
      notify(err?.message || 'Không thể lưu chi nhánh ghim. Vui lòng thử lại.', { type: 'warning' })
    },
  })
}

/**
 * Mutation cập nhật địa chỉ nhanh cho 1 chi nhánh
 */
export function useSaveBranchAddressMutation() {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)

  return useMutation({
    mutationFn: ({ branchKey, address }: { branchKey: string; address: string }) =>
      customBranchConfigService.saveBranchAddress(
        branchKey,
        address,
        currentUser?.username || currentUser?.name || 'admin',
      ),
    onSuccess: (savedConfig) => {
      queryClient.setQueryData(queryKeys.customBranchConfig.config(), savedConfig)
      queryClient.invalidateQueries({ queryKey: queryKeys.customBranchConfig.all })
      notify('Đã cập nhật địa chỉ chi nhánh thành công!', { type: 'success' })
    },
    onError: (err: any) => {
      console.error('Lỗi khi lưu địa chỉ chi nhánh:', err)
      notify(err.message || 'Không thể lưu địa chỉ chi nhánh. Vui lòng thử lại.', {
        type: 'warning',
      })
    },
  })
}
