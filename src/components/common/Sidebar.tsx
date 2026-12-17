import React, { useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  MessagesSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Settings,
  ShoppingCart,
  UserCheck,
  Users,
  X,
  LucideIcon,
} from 'lucide-react'
import { PageType } from '../../types'
import { useAuthStore } from '../../store/useAuthStore'
import { useChatV2Badge } from '../../services/chatV2Runtime'
import { SidebarBanner } from './SidebarBanner'
import { determinePhanQuyen } from '../../services/auth.service'
import { ERP_INSTANCES } from '../../services/apiClient'

interface NavItemDef {
  label: string
  page: PageType
  path: string
  icon: LucideIcon
}

const navItems: NavItemDef[] = [
  { label: 'Tổng quan', page: 'dashboard', path: '/', icon: LayoutDashboard },
  { label: 'Telesale', page: 'telesale', path: '/telesale', icon: Phone },
  { label: 'Khách tiềm năng', page: 'leads', path: '/leads', icon: Users },
  { label: 'Đơn hàng', page: 'orders', path: '/orders', icon: ShoppingCart },
  { label: 'Tài liệu đào tạo', page: 'training', path: '/training', icon: BookOpen },
  { label: 'Báo cáo', page: 'reports', path: '/reports', icon: BarChart3 },
  { label: 'Quản lý nhân viên', page: 'users', path: '/users', icon: UserCheck },
]

interface SidebarProps {
  open: boolean
  close: () => void
  page?: PageType
  setPage?: (page: PageType) => void
  collapsed: boolean
  setCollapsed: (collapsed: boolean) => void
}

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  close,
  page,
  setPage,
  collapsed,
  setCollapsed,
}) => {
  const navigate = useNavigate()
  const location = useLocation()

  // Xác định trang hiện tại dựa trên URL hoặc prop truyền vào
  const getCurrentPage = (): PageType => {
    if (page) return page
    const p = location.pathname.replace('/', '')
    if (!p) return 'dashboard'
    return p as PageType
  }

  const activePage = getCurrentPage()

  const user = useAuthStore((s) => s.user)
  const activeErp = useAuthStore((s) => s.activeErp)
  // Chat nội bộ (lưu trên R2): tin chưa đọc + lời mời kết bạn đang chờ → nút đỏ
  const chatV2Badge = useChatV2Badge()

  // Phân quyền: Chỉ admin và trưởng nhóm mới được xem màn hình Báo cáo; chỉ Admin mới được xem Quản lý nhân viên
  const pq = determinePhanQuyen(user)
  const canViewReports = pq === 'admin' || pq === 'truong_nhom'
  const isAdmin = pq === 'admin'

  const visibleNavItems = useMemo(() => {
    return navItems.filter((item) => {
      if (item.page === 'reports') {
        return canViewReports
      }
      if (item.page === 'users') {
        return isAdmin
      }
      return true
    })
  }, [canViewReports, isAdmin])

  const handleNavClick = (targetPage: PageType, path: string) => {
    if (setPage) setPage(targetPage)
    navigate(path)
    close()
  }

  return (
    <aside className={`sidebar ${open ? 'is-open' : ''} ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="sidebar-top">
        <div
          className="brand brand-text"
          style={{
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            background: '#ffffff',
            padding: '5px 10px',
            borderRadius: '8px',
            maxWidth: '180px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          }}
          onClick={() => navigate('/')}
        >
          <img
            src="/logo-thayloitainha.webp"
            alt="Thay Lõi Tại Nhà"
            style={{
              height: '24px',
              width: '100%',
              objectFit: 'contain',
              display: 'block',
            }}
          />
        </div>
        <button
          title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
          className="collapse-sidebar"
          onClick={() => setCollapsed(!collapsed)}
          type="button"
        >
          {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
        </button>
        <button className="mobile-close" onClick={close} type="button">
          <X size={21} />
        </button>
      </div>

      <div className="workspace">
        <span className="workspace-dot" />
        <em>{ERP_INSTANCES[activeErp]?.name.toUpperCase() || 'KHÔNG GIAN LÀM VIỆC'}</em>
      </div>

      <nav>
        {visibleNavItems.map(({ label, page: itemPage, path, icon: Icon }) => (
          <button
            key={label}
            title={label}
            type="button"
            onClick={() => handleNavClick(itemPage, path)}
            className={`nav-item ${activePage === itemPage ? 'active' : ''}`}
          >
            <Icon size={19} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Widget Banner nội bộ (trình chiếu ảnh) */}
      <SidebarBanner collapsed={collapsed} />

      <div className="sidebar-bottom">
        <button
          title="Chat nội bộ"
          type="button"
          onClick={() => handleNavClick('chat-v2', '/chat-v2')}
          className={`nav-item ${activePage === 'chat-v2' ? 'active' : ''}`}
        >
          <MessagesSquare size={19} />
          <span>Chat nội bộ</span>
          {chatV2Badge.total > 0 && (
            <span
              className="unread-badge"
              data-testid="chat-v2-badge"
              title={`${chatV2Badge.unread} tin nhắn chưa đọc${
                chatV2Badge.requests > 0 ? `, ${chatV2Badge.requests} lời mời kết bạn` : ''
              }`}
            >
              {chatV2Badge.total > 99 ? '99+' : chatV2Badge.total}
            </span>
          )}
        </button>

        <button
          title="Cài đặt"
          type="button"
          onClick={() => handleNavClick('settings', '/settings')}
          className={`nav-item ${activePage === 'settings' ? 'active' : ''}`}
        >
          <Settings size={19} />
          <span>Cài đặt</span>
        </button>
      </div>
    </aside>
  )
}

export default Sidebar
