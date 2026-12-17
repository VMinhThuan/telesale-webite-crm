import { useEffect, useMemo } from 'react'
import { useAuthStore } from '../store/useAuthStore'
import { useUserLists } from './useAuth'
import { normalizeErpUsers } from '../utils/normalizeErpUser'
import { startChatV2, stopChatV2 } from '../services/chatV2Runtime'
import { toUid } from '../types/chatV2'
import { determinePhanQuyen } from '../services/auth.service'

export interface ChatDirectoryUser {
  uid: string
  id: string
  name: string
  chucVu: string
  department: string
  email?: string
  avatar: string | null
}

/**
 * Chạy engine Chat V2 nền khi đã đăng nhập. Gắn một lần ở AppShell
 * để thông báo tin nhắn và nút đỏ hoạt động ở mọi trang.
 */
export function useChatV2Bootstrap(): void {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const user = useAuthStore((s) => s.user)
  const activeErp = useAuthStore((s) => s.activeErp)
  const userId = user?.id
  const userName = user?.name || user?.username || ''
  const isAdmin = determinePhanQuyen(user) === 'admin'

  useEffect(() => {
    if (!isAuthenticated || userId === undefined || userId === null || userId === '') {
      stopChatV2()
      return
    }
    startChatV2({ erp: activeErp, userId, userName, isAdmin })
    return () => stopChatV2()
  }, [isAuthenticated, userId, userName, activeErp, isAdmin])
}

/** Danh bạ nhân sự của ERP đang dùng (đã loại bản thân) để tìm kiếm và nhắn tin */
export function useChatDirectory(): { users: ChatDirectoryUser[]; byUid: Record<string, ChatDirectoryUser>; isLoading: boolean } {
  const activeErp = useAuthStore((s) => s.activeErp)
  const meId = useAuthStore((s) => s.user?.id)
  const { data, isLoading } = useUserLists()

  return useMemo(() => {
    const me = meId !== undefined ? toUid(activeErp, meId) : null
    const users = normalizeErpUsers(data)
      .map<ChatDirectoryUser>((u) => ({
        uid: toUid(activeErp, u.id),
        id: u.id,
        name: u.name,
        chucVu: u.chucVu,
        department: u.department,
        email: u.email,
        avatar: u.avatar,
      }))
      .filter((u) => u.uid !== me)
    const byUid: Record<string, ChatDirectoryUser> = {}
    users.forEach((u) => (byUid[u.uid] = u))
    return { users, byUid, isLoading }
  }, [data, activeErp, meId, isLoading])
}
