import React, { Suspense, lazy, useEffect, useState } from 'react'
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { Dialog } from '@/components/common/Dialog'
import { ChatV2Toasts } from '@/components/common/ChatV2Toasts'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { FaceVerificationGate } from '@/components/common/FaceVerificationGate'
import { FloatingCallWidget } from '@/components/common/FloatingCallWidget'
import { ProtectedRoute } from '@/components/common/ProtectedRoute'
import { Sidebar } from '@/components/common/Sidebar'
import { Toast } from '@/components/common/Toast'
import { Topbar } from '@/components/common/Topbar'
import { TableSkeleton } from '@/components/ui/TableSkeleton'
import { useChatV2Bootstrap } from '@/hooks/useChatV2'
import { useEnums } from '@/hooks/useEnums'
import sipService from '@/services/sipService'
import tabLeaderService from '@/services/tabLeaderService'
import { useAuthStore } from '@/store/useAuthStore'
import { useCallStore } from '@/store/useCallStore'
import { useTelesaleCallStore } from '@/store/useTelesaleCallStore'
import { DialogState, PageType } from '@/types'
import { notify, ToastType } from '@/utils/notify'
import { getEffectiveSipConfig } from '@/utils/sip'
import { parseSipTermination } from '@/utils/sipCallParser'

// Code-splitting các trang qua React.lazy giúp tối ưu dung lượng tải ban đầu
const LoginPage = lazy(() =>
  import('@/pages/Login').then((m) => ({ default: m.LoginPage })),
)
const Dashboard = lazy(() =>
  import('@/pages/Dashboard').then((m) => ({ default: m.Dashboard })),
)
const Telesale = lazy(() =>
  import('@/pages/Telesale').then((m) => ({ default: m.Telesale })),
)
const Leads = lazy(() =>
  import('@/pages/Leads').then((m) => ({ default: m.Leads })),
)
const Orders = lazy(() =>
  import('@/pages/Orders').then((m) => ({ default: m.Orders })),
)
const Training = lazy(() =>
  import('@/pages/Training').then((m) => ({ default: m.Training })),
)
const Reports = lazy(() =>
  import('@/pages/Reports').then((m) => ({ default: m.Reports })),
)
const ChatV2 = lazy(() =>
  import('@/pages/ChatV2').then((m) => ({ default: m.ChatV2 })),
)
const SettingsPage = lazy(() =>
  import('@/pages/Settings').then((m) => ({ default: m.SettingsPage })),
)
const UserManagement = lazy(() =>
  import('@/pages/UserManagement').then((m) => ({ default: m.UserManagement })),
)

const AppShell: React.FC = () => {
  const location = useLocation()
  const navigate = useNavigate()

  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [toast, setToast] = useState<{ message: string; type?: ToastType } | null>(null)
  const [dialog, setDialog] = useState<DialogState | null>(null)

  // Tự động tải trước và cache toàn bộ danh mục enums vào React Query lúc mở ứng dụng
  useEnums()

  // Chat nội bộ chạy nền (lưu trên R2) để có thông báo tin nhắn & nút đỏ ở mọi trang
  useChatV2Bootstrap()

  // Khởi tạo và quản lý quyền sở hữu SIP giữa các Browser Tab toàn cục
  useEffect(() => {
    tabLeaderService.init()
    tabLeaderService.setActiveCallsChecker(() => sipService.hasActiveCalls())

    const unsubscribeLeader = tabLeaderService.onLeaderChange((isMaster) => {
      if (!isMaster) {
        // Khi tab này mất quyền Master (bị chuyển quyền sang tab khác hoặc master nhường quyền),
        // giải phóng ngay User Agent SIP trên tab này để không có 2 tab cùng duy trì SIP UA.
        sipService.destroy()
      } else {
        const currentUser = useAuthStore.getState().user
        const config = getEffectiveSipConfig(currentUser)
        if (config) {
          sipService.init(config)
        }
      }
    })

    // Khi app vừa mount, nếu là Master tab và đã có user sipConfig thì tự động init
    if (tabLeaderService.isLeader()) {
      const currentUser = useAuthStore.getState().user
      const config = getEffectiveSipConfig(currentUser)
      if (config) {
        sipService.init(config)
      }
    }

    return () => {
      unsubscribeLeader()
    }
  }, [])

  // Tự động kết nối máy nhánh SIP khi thông tin đăng nhập user sẵn sàng
  const currentUser = useAuthStore((s) => s.user)
  useEffect(() => {
    if (currentUser && tabLeaderService.isLeader()) {
      const config = getEffectiveSipConfig(currentUser)
      if (config) {
        sipService.init(config)
      }
    }
  }, [currentUser])

  // Theo dõi bộ đếm thời lượng đàm thoại 3 line trên toàn ứng dụng (kể cả khi chuyển trang)
  useEffect(() => {
    const timer = setInterval(() => {
      useTelesaleCallStore.getState().tickDurations()
      useCallStore.getState().tickDuration()
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Lắng nghe và đồng bộ sự kiện cuộc gọi SIP toàn cục xuyên suốt các trang (kể cả khi rời trang Telesale)
  useEffect(() => {
    const unsubscribeCall = sipService.onCallStateChange((event) => {
      const lineId = event.lineId
      const activeTabId = useTelesaleCallStore.getState().activeTabId

      if (event.status === 'calling' || event.status === 'progress') {
        useTelesaleCallStore.getState().updateTab(lineId, { status: 'calling', terminationInfo: null })
        if (lineId === activeTabId) {
          useCallStore.setState({ status: 'calling' })
        }
      } else if (event.status === 'connected') {
        useTelesaleCallStore.getState().updateTab(lineId, { status: 'connected', isHeld: false })
        if (lineId === activeTabId) {
          useCallStore.setState({ status: 'connected', isHeld: false })
        }
      } else if (event.status === 'paused') {
        useTelesaleCallStore.getState().updateTab(lineId, { status: 'paused', isHeld: true })
        if (lineId === activeTabId) {
          useCallStore.setState({ status: 'paused', isHeld: true })
        }
      } else if (event.status === 'ended' || event.status === 'failed') {
        const currentTabs = useTelesaleCallStore.getState().tabs
        const targetTab = currentTabs.find((t) => t.id === lineId)

        const parsedTermination = parseSipTermination({
          status: event.status,
          originator: event.originator,
          cause: event.cause,
          sipStatusCode: event.sipStatusCode,
          reasonPhrase: event.reasonPhrase,
          reasonHeader: event.reasonHeader,
          wasConfirmed: event.wasConfirmed,
          durationSec: targetTab?.durationSec || 0,
        })

        useTelesaleCallStore.getState().updateTab(lineId, {
          status: 'ended',
          isHeld: false,
          terminationInfo: parsedTermination,
        })

        // Tự động gợi ý kết quả CRM trên bản nháp của tab nếu chưa chọn kết quả
        if (parsedTermination.suggestedOutcome) {
          const currentDraft = useTelesaleCallStore.getState().getTabDraft(lineId)
          if (!currentDraft.outcome || currentDraft.outcome === 'potential') {
            useTelesaleCallStore.getState().updateTabDraft(lineId, {
              outcome: parsedTermination.suggestedOutcome,
            })
          }
        }

        // Kiểm tra nếu line kết thúc là line active HOẶC không còn line nào đang gọi/kết nối/giữ máy
        const remainingActiveTab = currentTabs.find(
          (t) => t.id !== lineId && (t.status === 'calling' || t.status === 'connected' || t.status === 'paused'),
        )

        if (!remainingActiveTab) {
          useCallStore.getState().endCall()
        } else if (lineId === activeTabId) {
          useCallStore.setState({
            status: remainingActiveTab.status,
            isHeld: remainingActiveTab.isHeld,
            isMuted: remainingActiveTab.isMuted,
            caller: {
              customerName: remainingActiveTab.customer?.customer_name || 'Khách hàng',
              phoneMasked: remainingActiveTab.callerNumber || '*** *** ***',
            },
            durationSec: remainingActiveTab.durationSec,
          })
        }

        if (parsedTermination.code !== 'local_hangup' && parsedTermination.code !== 'local_canceled') {
          notify(`Line ${lineId}: ${parsedTermination.label}`)
        }
      }
    })

    return () => {
      unsubscribeCall()
    }
  }, [])

  // Đảm bảo gác máy mọi cuộc gọi và ngắt kết nối SIP UA khi đóng tab/trình duyệt hoặc unmount AppShell
  useEffect(() => {
    const handleWindowUnload = () => {
      try {
        sipService.destroy()
      } catch (e) {
        console.warn('Lỗi khi dọn dẹp SIP lúc đóng trình duyệt:', e)
      }
    }

    window.addEventListener('beforeunload', handleWindowUnload)
    window.addEventListener('pagehide', handleWindowUnload)

    return () => {
      window.removeEventListener('beforeunload', handleWindowUnload)
      window.removeEventListener('pagehide', handleWindowUnload)
      try {
        sipService.destroy()
      } catch (e) {
        console.warn('Lỗi khi dọn dẹp SIP lúc unmount AppShell:', e)
      }
    }
  }, [])

  useEffect(() => {
    let timeoutId: number
    const onToast = (event: Event) => {
      const customEvent = event as CustomEvent<any>
      let message = ''
      let type: ToastType = 'info'
      let duration = 2800

      if (typeof customEvent.detail === 'string') {
        message = customEvent.detail
      } else if (customEvent.detail && typeof customEvent.detail === 'object') {
        message = customEvent.detail.message || ''
        type = customEvent.detail.type || 'info'
        duration =
          customEvent.detail.duration ||
          (type === 'warning' || type === 'error' ? 4500 : 2800)
      }

      setToast({ message, type })
      window.clearTimeout(timeoutId)
      timeoutId = window.setTimeout(() => setToast(null), duration)
    }

    const onUnauthorized = (event: Event) => {
      const customEvent = event as CustomEvent<{ message: string }>
      setToast({
        message: customEvent.detail?.message || 'Phiên làm việc hết hạn.',
        type: 'error',
      })

      // Dọn dẹp SIP session và reset trạng thái cuộc gọi khi hết hạn phiên
      try {
        useAuthStore.getState().logout()
      } catch (e) {
        console.warn('Lỗi khi đăng xuất trên sự kiện unauthorized:', e)
        try {
          sipService.destroy()
        } catch {
          // ignore
        }
        useTelesaleCallStore.getState().resetTabs()
        useCallStore.getState().resetCall()
      }

      const current = location.pathname + location.search
      const redirectParam = current !== '/' ? `&redirect=${encodeURIComponent(current)}` : ''
      navigate(`/login?session_expired=true${redirectParam}`, { replace: true })
    }

    window.addEventListener('salesflow:toast', onToast)
    window.addEventListener('salesflow:unauthorized', onUnauthorized)

    return () => {
      window.removeEventListener('salesflow:toast', onToast)
      window.removeEventListener('salesflow:unauthorized', onUnauthorized)
      window.clearTimeout(timeoutId)
    }
  }, [location.pathname, location.search, navigate])

  // Xác định tiêu đề trang dựa trên đường dẫn URL hiện tại
  const getPageTitle = (pathname: string): string => {
    switch (pathname) {
      case '/telesale':
        return 'Telesale'
      case '/leads':
        return 'Khách tiềm năng'
      case '/orders':
        return 'Đơn hàng'
      case '/training':
        return 'Tài liệu đào tạo'
      case '/reports':
        return 'Báo cáo'
      case '/chat-v2':
        return 'Chat nội bộ'
      case '/settings':
        return 'Cài đặt'
      case '/users':
        return 'Quản lý nhân viên'
      default:
        return 'Tổng quan'
    }
  }

  const handleNavigatePage = (p: PageType) => {
    navigate(p === 'dashboard' ? '/' : `/${p}`)
  }

  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <Sidebar
        open={open}
        close={() => setOpen(false)}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
      />

      <main>
        <Topbar
          pageTitle={getPageTitle(location.pathname)}
          setPage={handleNavigatePage}
          openSidebar={() => setOpen(true)}
          onOpenLogin={() => navigate('/login')}
        />

        {/* Tầng ErrorBoundary cấp Page (tự động reset khi chuyển route qua resetKeys) */}
        <ErrorBoundary level="page" resetKeys={[location.pathname]}>
          <Suspense
            fallback={
              <div style={{ padding: '28px 34px' }}>
                <TableSkeleton rows={8} cols={4} standalone />
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/telesale" element={<Telesale />} />
              <Route path="/leads" element={<Leads onOpenDialog={setDialog} />} />
              <Route path="/orders" element={<Orders onOpenDialog={setDialog} />} />
              <Route
                path="/training"
                element={<Training onOpenDialog={setDialog} setPage={handleNavigatePage} />}
              />
              <Route path="/reports" element={<Reports />} />
              {/* Module Trò chuyện cũ đã ẩn: mọi đường dẫn / liên kết cũ chuyển sang Chat nội bộ */}
              <Route path="/chat" element={<Navigate to="/chat-v2" replace />} />
              <Route path="/chat-v2" element={<ChatV2 />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/users" element={<UserManagement />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      <div
        className={`overlay ${open ? 'show' : ''}`}
        onClick={() => setOpen(false)}
      />

      {/* Floating Call Widget toàn cục bảo toàn phiên gọi liên trang */}
      <FloatingCallWidget />
      <ChatV2Toasts />

      {/* Thông báo và Hộp thoại toàn cục */}
      <Toast
        message={toast?.message || ''}
        type={toast?.type}
        onClose={() => setToast(null)}
      />
      <Dialog dialog={dialog} onClose={() => setDialog(null)} />
    </div>
  )
}

export const App: React.FC = () => {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      {/* Tầng ErrorBoundary cấp Layout bao bọc toàn bộ ứng dụng */}
      <ErrorBoundary level="layout">
        <Suspense
          fallback={
            <div
              style={{
                display: 'grid',
                placeItems: 'center',
                height: '100vh',
                background: '#f8fafc',
              }}
            >
              <div style={{ padding: '28px 34px', width: '100%', maxWidth: '800px' }}>
                <TableSkeleton rows={8} cols={4} standalone />
              </div>
            </div>
          }
        >
          <Routes>
            {/* Tuyến đường công khai: Trang đăng nhập toàn màn hình */}
            <Route path="/login" element={<LoginPage />} />

            {/* Toàn bộ tuyến đường nghiệp vụ nội bộ: Bảo vệ bởi Route Guard */}
            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  {/* Bắt buộc quét khuôn mặt thành công mới được vào ứng dụng */}
                  <FaceVerificationGate>
                    <AppShell />
                  </FaceVerificationGate>
                </ProtectedRoute>
              }
            />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}

export default App