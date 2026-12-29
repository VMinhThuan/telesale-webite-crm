import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search, UserRound, Users } from 'lucide-react'

export interface EmployeeOption {
  id: string
  name: string
  sub?: string
}

interface EmployeeFilterProps {
  /** 'all' | 'ctv' | 'self' | id nhân sự */
  value: string
  onChange: (value: string) => void
  allLabel: string
  /** Bỏ trống để ẩn mục "Của tôi" (Báo cáo: trưởng nhóm chỉ thấy thành viên nhóm) */
  selfLabel?: string
  options: EmployeeOption[]
  /** Nhân sự gắn tag Sale CTV (phần "Cộng Tác Viên") */
  ctvOptions: EmployeeOption[]
  /** Tên phần thứ nhất, mặc định "Toàn bộ nhân viên" */
  allTabLabel?: string
  /** Nhãn hiển thị trên nút (tên nhân sự đang xem) */
  currentLabel: string
  /** Không có nhân sự nào để chọn thêm (VD: trưởng nhóm chưa được xếp nhóm) */
  emptyHint?: string
  /** Tắt mục "tất cả" (khi không có ai để cộng dồn) */
  disableAll?: boolean
  /** VD 'dbf-lg' để nút cao 36px cho khớp thanh công cụ */
  className?: string
}

const normalize = (v: string) =>
  (v || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()

/** Bộ lọc nhân sự cho Tổng quan: bấm để xổ danh sách có tìm kiếm, chọn 1 người để xem số liệu của họ */
export const EmployeeFilter: React.FC<EmployeeFilterProps> = ({
  value,
  onChange,
  allLabel,
  selfLabel,
  options,
  ctvOptions,
  allTabLabel = 'Toàn bộ nhân viên',
  currentLabel,
  emptyHint,
  disableAll,
  className,
}) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'all' | 'ctv'>('all')
  const tabOptions = tab === 'ctv' ? ctvOptions : options

  // Mở ra đúng phần đang xem; đang xem 1 người thì giữ phần vừa dùng
  const toggle = () => {
    if (!open) {
      if (value === 'ctv') setTab('ctv')
      else if (value === 'all' || value === 'self') setTab('all')
    }
    setOpen(!open)
  }
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const filtered = useMemo(() => {
    const q = normalize(query)
    const list = q ? tabOptions.filter((o) => normalize(o.name).includes(q)) : tabOptions
    return list
  }, [tabOptions, query])

  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
    setQuery('')
  }

  return (
    <div className={`dbf ${className || ''}`} ref={rootRef}>
      <button
        type="button"
        className={`dbf-btn ${value !== 'all' ? 'is-filtered' : ''}`}
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Lọc theo nhân sự"
      >
        <Users size={14} />
        <span className="dbf-btn-text">{currentLabel}</span>
        <ChevronDown size={14} />
      </button>

      {open && (
        <div className="dbf-pop" role="dialog" aria-label="Chọn nhân sự">
          <div className="dbf-tabs" role="tablist" aria-label="Nhóm nhân sự">
            {([
              ['all', allTabLabel, options.length],
              ['ctv', 'Cộng Tác Viên', ctvOptions.length],
            ] as const).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`dbf-tab ${tab === key ? 'is-on' : ''}`}
                onClick={() => setTab(key)}
              >
                {label} ({count})
              </button>
            ))}
          </div>
          <div className="dbf-search">
            <Search size={14} />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo tên nhân sự..."
              aria-label="Tìm nhân sự"
            />
          </div>
          <div className="dbf-list" role="listbox" aria-label="Danh sách nhân sự">
            {!query && tab === 'ctv' && (
              <>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === 'ctv'}
                  disabled={ctvOptions.length === 0}
                  className={`dbf-item ${value === 'ctv' ? 'is-on' : ''}`}
                  onClick={() => pick('ctv')}
                >
                  <Users size={15} />
                  <span>Tất cả Cộng Tác Viên</span>
                  {value === 'ctv' && <Check size={14} />}
                </button>
                <div className="dbf-sep">CỘNG TÁC VIÊN ({ctvOptions.length})</div>
              </>
            )}
            {!query && tab === 'all' && (
              <>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === 'all'}
                  disabled={disableAll}
                  className={`dbf-item ${value === 'all' ? 'is-on' : ''}`}
                  onClick={() => pick('all')}
                >
                  <Users size={15} />
                  <span>{allLabel}</span>
                  {value === 'all' && <Check size={14} />}
                </button>
                {selfLabel && <button
                  type="button"
                  role="option"
                  aria-selected={value === 'self'}
                  className={`dbf-item ${value === 'self' ? 'is-on' : ''}`}
                  onClick={() => pick('self')}
                >
                  <UserRound size={15} />
                  <span>{selfLabel}</span>
                  {value === 'self' && <Check size={14} />}
                </button>}
                <div className="dbf-sep">NHÂN SỰ ({options.length})</div>
              </>
            )}
            {tab === 'ctv' && ctvOptions.length === 0 && (
              <div className="dbf-empty">Không có ai được gắn tag Sale CTV. Admin gắn tag ở mục Quản lý nhân viên.</div>
            )}
            {tab === 'all' && options.length === 0 && emptyHint && <div className="dbf-empty">{emptyHint}</div>}
            {tabOptions.length > 0 && filtered.length === 0 && (
              <div className="dbf-empty">Không tìm thấy "{query}".</div>
            )}
            {filtered.map((o) => (
              <button
                key={o.id}
                type="button"
                role="option"
                aria-selected={value === o.id}
                className={`dbf-item ${value === o.id ? 'is-on' : ''}`}
                onClick={() => pick(o.id)}
              >
                <span className="dbf-avatar">{o.name.trim().slice(0, 1).toUpperCase()}</span>
                <span className="dbf-item-text">
                  <b>{o.name}</b>
                  {o.sub && <small>{o.sub}</small>}
                </span>
                {value === o.id && <Check size={14} />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
