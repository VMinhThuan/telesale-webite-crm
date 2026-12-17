import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { NormalizedErpUser } from '../../../utils/normalizeErpUser'

export interface UserPickerListProps {
  /** Nhãn cho nhóm checkbox (dùng cho trình đọc màn hình) */
  label: string
  users: NormalizedErpUser[]
  selectedIds: string[]
  onChange: (ids: string[]) => void
  /** Ghi chú phụ theo từng người (vd: "Đang ở nhóm A") */
  getHint?: (user: NormalizedErpUser) => string | null
  emptyText?: string
  maxHeight?: number
  /** Id không cho chọn (vd: đã được chọn ở vai trò đối lập). Dòng bị mờ và không bấm được */
  disabledIds?: string[]
  /** false: chỉ chọn 1 người (radio). Mặc định chọn nhiều (checkbox) */
  multiple?: boolean
}

/**
 * Chuẩn hóa chuỗi để tìm kiếm không phân biệt dấu tiếng Việt và hoa/thường
 * (gõ "nguyen ngoc" vẫn tìm thấy "Nguyễn Ngọc")
 */
export function toSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

/**
 * Danh sách người dùng có ô tìm kiếm theo tên (không phân biệt dấu), chọn 1 hoặc nhiều người
 */
export const UserPickerList: React.FC<UserPickerListProps> = ({
  label,
  users,
  selectedIds,
  onChange,
  getHint,
  emptyText = 'Không có nhân sự phù hợp.',
  maxHeight = 220,
  multiple = true,
  disabledIds,
}) => {
  const disabled = useMemo(() => new Set(disabledIds || []), [disabledIds])
  const [query, setQuery] = useState('')
  const selected = useMemo(() => new Set(selectedIds), [selectedIds])

  const visibleUsers = useMemo(() => {
    const q = toSearchText(query)
    const list = q
      ? users.filter(
          (u) =>
            toSearchText(u.name).includes(q) ||
            toSearchText(u.accountDisplay).includes(q) ||
            (u.surname && toSearchText(u.surname).includes(q)),
        )
      : users
    // Chọn nhiều: người đã chọn nổi lên đầu. Chọn 1: giữ nguyên thứ tự để danh sách không nhảy khi bấm
    if (!multiple) return list
    return [...list].sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)))
  }, [users, query, selected, multiple])

  const toggle = (id: string) => {
    if (disabled.has(id)) return
    if (!multiple) {
      onChange([id])
      return
    }
    onChange(selected.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id])
  }

  return (
    <div className="ug-picker">
      <div className="ug-picker-search">
        <Search size={14} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm theo tên, tài khoản, mã NV..."
          aria-label={`Tìm trong danh sách ${label}`}
        />
        <span className="ug-picker-count">
          {multiple ? `Đã chọn ${selectedIds.length}` : `${visibleUsers.length}/${users.length} người`}
        </span>
      </div>
      <div
        className="ug-picker-list"
        role={multiple ? 'group' : 'radiogroup'}
        aria-label={label}
        style={{ maxHeight }}
      >
        {visibleUsers.length === 0 ? (
          <div className="ug-picker-empty">{users.length === 0 ? emptyText : 'Không tìm thấy kết quả.'}</div>
        ) : (
          visibleUsers.map((u) => {
            const hint = getHint?.(u)
            return (
              <label
                key={u.id}
                className={`ug-picker-item ${selected.has(u.id) ? 'is-selected' : ''} ${
                  disabled.has(u.id) ? 'is-disabled' : ''
                }`}
              >
                <input
                  type={multiple ? 'checkbox' : 'radio'}
                  name={multiple ? undefined : `picker-${label}`}
                  checked={selected.has(u.id)}
                  disabled={disabled.has(u.id)}
                  onChange={() => toggle(u.id)}
                />
                <span className="ug-avatar">{u.name.charAt(0).toUpperCase()}</span>
                <span className="ug-picker-text">
                  <b>{u.name}</b>
                  <small>
                    {u.accountDisplay}
                    {u.surname ? ` · Mã ${u.surname}` : ''}
                  </small>
                </span>
                {hint && <span className="ug-picker-hint">{hint}</span>}
              </label>
            )
          })
        )}
      </div>
    </div>
  )
}

export default UserPickerList
