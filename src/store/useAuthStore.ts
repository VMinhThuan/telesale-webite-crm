import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'
import {
  clearStoredAuth,
  getActiveErp,
  getStoredToken,
  getStoredUser,
  setActiveErp as saveActiveErp,
  setStoredToken,
  setStoredUser,
} from '../services/apiClient'
import { ErpSource } from '../types/api'
import sipService from '../services/sipService'
import { useTelesaleCallStore } from './useTelesaleCallStore'
import { useCallStore } from './useCallStore'

export interface UserProfile {
  id: number | string
  name: string
  username: string
  role: string
  phan_quyen?: 'admin' | 'truong_nhom' | 'nhan_vien'
  phanQuyen?: 'admin' | 'truong_nhom' | 'nhan_vien'
  department?: string
  branchId?: number
  avatarUrl?: string
  email?: string
  contactNumber?: string
  surname?: string
  userExtension?: string
  chucVu?: string
  status?: string
  loaiNv?: string
  attendanceMethod?: string
  lastSeen?: string
  createdAt?: string
  listPdh?: Array<{ name: string; sdt: string }>
  features?: Record<string, boolean>
  bankName?: string
  bankAccountNumber?: string
  bankAccountName?: string
  bankQrImageUrl?: string | null
  frontImageUrl?: string | null
  leftImageUrl?: string | null
  rightImageUrl?: string | null
  isVerified?: boolean
  sipConfig?: {
    impi?: string
    impu?: string
    password?: string
    websocketProxyUrl?: string
    iceServerUrl?: string
    realm?: string
    displayName?: string
  }
}

export type FaceVerificationMethod = 'face' | 'manual'

interface AuthState {
  activeErp: ErpSource
  token: string | null
  user: UserProfile | null
  isAuthenticated: boolean
  /** Thời điểm quét khuôn mặt thành công trong phiên đăng nhập hiện tại (null = chưa quét) */
  faceVerifiedAt: string | null
  /** Hình thức xác thực: quét khuôn mặt hoặc chấm công thủ công khi camera hỏng */
  faceVerificationMethod: FaceVerificationMethod | null

  // Actions
  setActiveErp: (erp: ErpSource) => void
  login: (token: string, user: UserProfile, erp?: ErpSource) => void
  logout: () => void
  updateUser: (partial: Partial<UserProfile>) => void
  markFaceVerified: (method?: FaceVerificationMethod) => void
}

export const useAuthStore = create<AuthState>()(
  devtools(
    persist(
      (set) => ({
        activeErp: getActiveErp(),
        token: getStoredToken(),
        user: getStoredUser(),
        isAuthenticated: Boolean(getStoredToken()),
        faceVerifiedAt: null,
        faceVerificationMethod: null,

        setActiveErp: (erp) => {
          saveActiveErp(erp)
          set({ activeErp: erp }, false, 'auth/setActiveErp')
        },

        login: (token, user, erp) => {
          const targetErp: ErpSource = erp || getActiveErp()
          if (!token) {
            clearStoredAuth()
            set(
              { token: null, user: null, isAuthenticated: false, faceVerifiedAt: null, faceVerificationMethod: null },
              false,
              'auth/login-failed',
            )
            return
          }
          saveActiveErp(targetErp)
          setStoredToken(token, targetErp)
          setStoredUser(user)
          set(
            {
              activeErp: targetErp,
              token,
              user,
              isAuthenticated: true,
              // Mỗi lần đăng nhập mới bắt buộc quét khuôn mặt lại
              faceVerifiedAt: null,
              faceVerificationMethod: null,
            },
            false,
            'auth/login-success',
          )
        },

        logout: () => {
          // 1. Hủy kết nối tổng đài SIP, gác máy toàn bộ các line
          try {
            sipService.destroy()
          } catch (e) {
            console.warn('Lỗi khi hủy SIP Service trong logout:', e)
          }

          // 2. Xóa sạch dữ liệu cuộc gọi, chiến dịch đã chọn và các tab Telesale
          try {
            const callState = useTelesaleCallStore.getState()
            callState.resetTabs()
            callState.setSelectedCampaignId(null)
            callState.setSelectedCampaignKey(null)
            useCallStore.getState().resetCall()
          } catch {
            // ignore
          }

          // 3. Xóa token và auth storage (giữ nguyên hệ thống đang chọn ở màn Login)
          clearStoredAuth()
          set(
            { token: null, user: null, isAuthenticated: false, faceVerifiedAt: null, faceVerificationMethod: null },
            false,
            'auth/logout',
          )
        },

        updateUser: (partial) =>
          set(
            (state) => {
              const updated = state.user ? { ...state.user, ...partial } : null
              setStoredUser(updated)
              return { user: updated }
            },
            false,
            'auth/updateUser',
          ),

        markFaceVerified: (method = 'face') =>
          set(
            { faceVerifiedAt: new Date().toISOString(), faceVerificationMethod: method },
            false,
            'auth/faceVerified',
          ),
      }),
      {
        name: 'salesflow_auth_storage',
        // Chỉ lưu token và user an toàn (loại bỏ mật khẩu SIP plain text) vào persistent storage
        partialize: (state) => {
          if (!state.user) {
            return {
              activeErp: state.activeErp,
              token: state.token,
              user: null,
              isAuthenticated: state.isAuthenticated,
              faceVerifiedAt: state.faceVerifiedAt,
              faceVerificationMethod: state.faceVerificationMethod,
            }
          }
          const safeUser = { ...state.user }
          if (safeUser.sipConfig) {
            const { password: _, ...safeSip } = safeUser.sipConfig
            safeUser.sipConfig = safeSip
          }
          return {
            activeErp: state.activeErp,
            token: state.token,
            user: safeUser,
            isAuthenticated: state.isAuthenticated,
            faceVerifiedAt: state.faceVerifiedAt,
            faceVerificationMethod: state.faceVerificationMethod,
          }
        },
      },
    ),
    { name: 'AuthStore' },
  ),
)

// Atomic Selectors giúp tối ưu hiệu năng render khi chỉ cần lấy một trường cụ thể
export const useAuthUser = () => useAuthStore((s) => s.user)
export const useIsAuthenticated = () => useAuthStore((s) => s.isAuthenticated)
export const useAuthToken = () => useAuthStore((s) => s.token)
export const useActiveErp = () => useAuthStore((s) => s.activeErp)
export const useIsFaceVerified = () => useAuthStore((s) => Boolean(s.faceVerifiedAt))

export default useAuthStore
