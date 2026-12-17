import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../constants/queryKeys'
import userGroupConfigService from '../services/userGroupConfig.service'
import { useAuthStore } from '../store/useAuthStore'
import { ErpSource } from '../types/api'
import {
  addGroup,
  removeGroup,
  setUserGroups,
  updateGroup,
  UserGroup,
  UserGroupInput,
  validateGroupInput,
} from '../types/userGroupConfig'
import { notify } from '../utils/notify'

/**
 * Danh sách nhóm CTV của ERP đang đăng nhập
 */
export function useUserGroups() {
  const activeErp = useAuthStore((s) => s.activeErp)
  const query = useQuery({
    queryKey: queryKeys.userGroupConfig.config(),
    queryFn: () => userGroupConfigService.getConfig(),
    staleTime: 1000 * 60 * 3,
  })

  const groups = useMemo<UserGroup[]>(
    () =>
      (query.data?.groups || [])
        .filter((g) => g.source_erp === activeErp)
        .sort((a, b) => a.name.localeCompare(b.name, 'vi')),
    [query.data?.groups, activeErp],
  )

  return { ...query, groups, allGroups: query.data?.groups || [] }
}

function useGroupMutation<TVars>(
  buildMutator: (
    vars: TVars,
    ctx: { erp: ErpSource; by: string },
  ) => (groups: UserGroup[]) => UserGroup[],
  successMessage: (vars: TVars) => string,
) {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const activeErp = useAuthStore((s) => s.activeErp)
  const by = currentUser?.username || currentUser?.name || 'admin'

  return useMutation({
    mutationFn: (vars: TVars) =>
      userGroupConfigService.updateGroups(buildMutator(vars, { erp: activeErp, by }), by),
    onSuccess: (saved, vars) => {
      queryClient.setQueryData(queryKeys.userGroupConfig.config(), saved)
      notify(successMessage(vars))
    },
    onError: (err: any) => {
      notify(err?.message || 'Không thể lưu nhóm. Vui lòng thử lại.')
    },
  })
}

/**
 * Admin tạo nhóm CTV mới (kiểm tra lại trùng tên trên bản mới nhất từ R2)
 */
export function useCreateUserGroupMutation() {
  return useGroupMutation<UserGroupInput>(
    (input, { erp, by }) =>
      (groups) => {
        const error = validateGroupInput(input, groups, erp)
        if (error) throw new Error(error)
        return addGroup(groups, input, erp, by)
      },
    (input) => `Đã tạo nhóm "${input.name.trim()}".`,
  )
}

export function useUpdateUserGroupMutation() {
  return useGroupMutation<{ groupId: string; input: UserGroupInput }>(
    ({ groupId, input }, { erp, by }) =>
      (groups) => {
        const error = validateGroupInput(input, groups, erp, groupId)
        if (error) throw new Error(error)
        return updateGroup(groups, groupId, input, by)
      },
    ({ input }) => `Đã cập nhật nhóm "${input.name.trim()}".`,
  )
}

export function useDeleteUserGroupMutation() {
  return useGroupMutation<{ groupId: string; name: string }>(
    ({ groupId }) =>
      (groups) =>
        removeGroup(groups, groupId),
    ({ name }) => `Đã xóa nhóm "${name}".`,
  )
}

/**
 * Gán nhóm cho 1 người dùng từ nút "Chỉnh sửa" ở danh sách nhân viên
 */
export function useSetUserGroupsMutation() {
  return useGroupMutation<{
    userId: string | number
    userName: string
    role: 'leader' | 'member'
    groupIds: string[]
  }>(
    ({ userId, role, groupIds }, { erp, by }) =>
      (groups) =>
        setUserGroups(groups, userId, role, groupIds, erp, by),
    ({ userName }) => `Đã cập nhật nhóm cho ${userName}.`,
  )
}
