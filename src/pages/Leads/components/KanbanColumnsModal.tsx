import React, { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Columns3,
  Edit2,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import {
  useKanbanConfig,
  useSaveKanbanColumnsMutation,
} from '../../../hooks/useKanbanConfig'
import {
  KANBAN_COLOR_PRESETS,
  KanbanColumnDef,
} from '../../../types/kanbanConfig'
import { notify } from '../../../utils/notify'

export interface KanbanColumnsModalProps {
  isOpen: boolean
  onClose: () => void
}

export const KanbanColumnsModal: React.FC<KanbanColumnsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { columns } = useKanbanConfig()
  const saveMutation = useSaveKanbanColumnsMutation()

  const [draftColumns, setDraftColumns] = useState<KanbanColumnDef[]>([])
  const [newTitle, setNewTitle] = useState('')
  const [newColor, setNewColor] = useState<string>(KANBAN_COLOR_PRESETS[0].value)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editColor, setEditColor] = useState<string>(KANBAN_COLOR_PRESETS[0].value)

  useEffect(() => {
    if (isOpen) {
      setDraftColumns(columns.map((c, idx) => ({ ...c, order: idx })))
      setNewTitle('')
      setNewColor(KANBAN_COLOR_PRESETS[0].value)
      setEditingId(null)
    }
  }, [isOpen, columns])

  const hasChanges = useMemo(() => {
    const normalizedOrig = columns.map((c, idx) => ({
      id: c.id,
      title: c.title,
      color: c.color,
      order: idx,
    }))
    const normalizedDraft = draftColumns.map((c, idx) => ({
      id: c.id,
      title: c.title,
      color: c.color,
      order: idx,
    }))
    return JSON.stringify(normalizedOrig) !== JSON.stringify(normalizedDraft)
  }, [columns, draftColumns])

  if (!isOpen) return null

  const handleAddColumn = () => {
    const trimmed = newTitle.trim()
    if (!trimmed) {
      notify('Vui lòng nhập tên cột Kanban mới.', { type: 'warning' })
      return
    }
    const isDuplicate = draftColumns.some(
      (c) => c.title.trim().toLocaleLowerCase('vi') === trimmed.toLocaleLowerCase('vi'),
    )
    if (isDuplicate) {
      notify(`Cột "${trimmed}" đã tồn tại. Vui lòng đặt tên khác.`, { type: 'warning' })
      return
    }

    const newCol: KanbanColumnDef = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      color: newColor,
      isDefault: false,
      order: draftColumns.length,
      createdAt: new Date().toISOString(),
    }

    // Chèn cột mới ngay trước cột "Đã tạo đơn" (closed) để luồng Kanban tự nhiên nhất
    const closedIdx = draftColumns.findIndex((c) => c.id === 'closed')
    let next: KanbanColumnDef[]
    if (closedIdx >= 0) {
      next = [
        ...draftColumns.slice(0, closedIdx),
        newCol,
        ...draftColumns.slice(closedIdx),
      ].map((c, idx) => ({ ...c, order: idx }))
    } else {
      next = [...draftColumns, newCol].map((c, idx) => ({ ...c, order: idx }))
    }

    setDraftColumns(next)
    setNewTitle('')
  }

  const handleStartEdit = (col: KanbanColumnDef) => {
    setEditingId(col.id)
    setEditTitle(col.title)
    setEditColor(col.color)
  }

  const handleConfirmEdit = () => {
    if (!editingId) return
    const trimmed = editTitle.trim()
    if (!trimmed) {
      notify('Tên cột không được để trống.', { type: 'warning' })
      return
    }
    const isDuplicate = draftColumns.some(
      (c) =>
        c.id !== editingId &&
        c.title.trim().toLocaleLowerCase('vi') === trimmed.toLocaleLowerCase('vi'),
    )
    if (isDuplicate) {
      notify(`Cột "${trimmed}" đã tồn tại.`, { type: 'warning' })
      return
    }

    setDraftColumns((prev) =>
      prev.map((c) =>
        c.id === editingId
          ? { ...c, title: trimmed, color: editColor, updatedAt: new Date().toISOString() }
          : c,
      ),
    )
    setEditingId(null)
  }

  const handleDeleteColumn = (col: KanbanColumnDef) => {
    if (col.isDefault) return
    if (
      window.confirm(
        `Bạn có chắc muốn xóa cột "${col.title}"? Các khách hàng đang nằm trong cột này sẽ tự động quay về cột mặc định theo trạng thái ERP.`,
      )
    ) {
      setDraftColumns((prev) =>
        prev
          .filter((c) => c.id !== col.id)
          .map((c, idx) => ({ ...c, order: idx })),
      )
      if (editingId === col.id) setEditingId(null)
    }
  }

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= draftColumns.length) return
    const next = [...draftColumns]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    setDraftColumns(next.map((c, idx) => ({ ...c, order: idx })))
  }

  const handleSave = async () => {
    try {
      await saveMutation.mutateAsync(draftColumns.map((c, idx) => ({ ...c, order: idx })))
      onClose()
    } catch {
      // Đã xử lý thông báo lỗi trong mutation
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.6)',
        backdropFilter: 'blur(3px)',
        zIndex: 9999,
        display: 'grid',
        placeItems: 'center',
        padding: '20px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saveMutation.isPending) {
          onClose()
        }
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '680px',
          maxHeight: '88vh',
          background: '#ffffff',
          borderRadius: '14px',
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1px solid #e2eaf4',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid #e8eff8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#f8fafd',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '9px',
                background: '#e8f2ff',
                color: '#2575df',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <Columns3 size={18} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1a335f' }}>
                  Quản lý cột Kanban
                </h2>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '10px',
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    border: '1px solid #bfdbfe',
                  }}
                >
                  ADMIN
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>
                Các cột tạo thêm sẽ tự động hiển thị trên bảng Kanban, bộ lọc Khách tiềm năng và mục Kết quả cuộc gọi ở màn Telesale.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saveMutation.isPending}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: 'none',
              background: '#eef2f7',
              color: '#64748b',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '18px 22px', overflowY: 'auto', flex: 1, display: 'grid', gap: '16px' }}>
          {/* Form thêm cột mới */}
          <div
            style={{
              padding: '14px',
              borderRadius: '10px',
              background: '#f8fafd',
              border: '1px solid #dce6f2',
              display: 'grid',
              gap: '10px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#1e3562' }}>
              Thêm cột mới
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddColumn()
                  }
                }}
                placeholder="VD: Hẹn gọi để xác minh, Hẹn chăm sóc định kỳ..."
                style={{
                  flex: 1,
                  minWidth: '220px',
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: '7px',
                  border: '1px solid #cbd8e8',
                  fontSize: '12.5px',
                  color: '#1e293b',
                  outline: 'none',
                  background: '#ffffff',
                }}
              />
              <button
                type="button"
                onClick={handleAddColumn}
                style={{
                  height: '36px',
                  padding: '0 14px',
                  borderRadius: '7px',
                  border: 'none',
                  background: '#2575df',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Plus size={15} />
                <span>Thêm cột</span>
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>Màu viền:</span>
              {KANBAN_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  title={preset.label}
                  onClick={() => setNewColor(preset.value)}
                  style={{
                    width: '22px',
                    height: '22px',
                    borderRadius: '50%',
                    background: preset.value,
                    border: newColor === preset.value ? '2px solid #0f172a' : '2px solid #ffffff',
                    boxShadow: '0 0 0 1px #cbd5e1',
                    cursor: 'pointer',
                    display: 'grid',
                    placeItems: 'center',
                    color: '#ffffff',
                  }}
                >
                  {newColor === preset.value && <Check size={12} />}
                </button>
              ))}
            </div>
          </div>

          {/* Danh sách cột hiện tại */}
          <div style={{ display: 'grid', gap: '8px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#1e3562' }}>
              Danh sách cột hiện có ({draftColumns.length})
            </div>

            {draftColumns.map((col, idx) => {
              const isEditing = editingId === col.id
              return (
                <div
                  key={col.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '9px',
                    border: '1px solid #e2eaf4',
                    borderLeft: `4px solid ${col.color}`,
                    background: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  {isEditing ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleConfirmEdit()
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        autoFocus
                        style={{
                          flex: 1,
                          minWidth: '160px',
                          height: '32px',
                          padding: '0 10px',
                          borderRadius: '6px',
                          border: '1px solid #2575df',
                          fontSize: '12px',
                          outline: 'none',
                        }}
                      />
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {KANBAN_COLOR_PRESETS.map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            onClick={() => setEditColor(p.value)}
                            style={{
                              width: '18px',
                              height: '18px',
                              borderRadius: '50%',
                              background: p.value,
                              border: editColor === p.value ? '2px solid #0f172a' : '1px solid #fff',
                              cursor: 'pointer',
                            }}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleConfirmEdit}
                        style={{
                          height: '30px',
                          padding: '0 10px',
                          borderRadius: '6px',
                          border: 'none',
                          background: '#2575df',
                          color: '#fff',
                          fontSize: '11.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Xong
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        style={{
                          height: '30px',
                          padding: '0 8px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          color: '#64748b',
                          fontSize: '11.5px',
                          cursor: 'pointer',
                        }}
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            width: '10px',
                            height: '10px',
                            borderRadius: '50%',
                            background: col.color,
                            flexShrink: 0,
                          }}
                        />
                        <strong style={{ fontSize: '12.5px', color: '#1a335f' }}>
                          {col.title}
                        </strong>
                        {col.isDefault ? (
                          <span
                            style={{
                              fontSize: '10px',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              background: '#f1f5f9',
                              color: '#64748b',
                              fontWeight: 600,
                            }}
                          >
                            Mặc định ERP
                          </span>
                        ) : (
                          <span
                            style={{
                              fontSize: '10px',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              background: '#eff6ff',
                              color: '#2575df',
                              fontWeight: 600,
                            }}
                          >
                            Tùy chỉnh · Ghi nhận potential
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, -1)}
                          disabled={idx === 0}
                          title="Di chuyển lên"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '6px',
                            border: '1px solid #e2e8f0',
                            background: '#fff',
                            color: idx === 0 ? '#cbd5e1' : '#475569',
                            display: 'grid',
                            placeItems: 'center',
                            cursor: idx === 0 ? 'not-allowed' : 'pointer',
                          }}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, 1)}
                          disabled={idx === draftColumns.length - 1}
                          title="Di chuyển xuống"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '6px',
                            border: '1px solid #e2e8f0',
                            background: '#fff',
                            color: idx === draftColumns.length - 1 ? '#cbd5e1' : '#475569',
                            display: 'grid',
                            placeItems: 'center',
                            cursor: idx === draftColumns.length - 1 ? 'not-allowed' : 'pointer',
                          }}
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEdit(col)}
                          title="Đổi tên / màu"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '6px',
                            border: '1px solid #e2e8f0',
                            background: '#fff',
                            color: '#2575df',
                            display: 'grid',
                            placeItems: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <Edit2 size={13} />
                        </button>
                        {!col.isDefault && (
                          <button
                            type="button"
                            onClick={() => handleDeleteColumn(col)}
                            title="Xóa cột này"
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '6px',
                              border: '1px solid #fecdd3',
                              background: '#fff1f2',
                              color: '#e11d48',
                              display: 'grid',
                              placeItems: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 22px',
            borderTop: '1px solid #e8eff8',
            background: '#f8fafd',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={saveMutation.isPending}
            style={{
              height: '38px',
              padding: '0 16px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#475569',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!hasChanges || saveMutation.isPending}
            style={{
              height: '38px',
              padding: '0 18px',
              borderRadius: '8px',
              border: 'none',
              background: !hasChanges || saveMutation.isPending ? '#94a3b8' : '#2575df',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: !hasChanges || saveMutation.isPending ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {saveMutation.isPending && <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />}
            <span>{hasChanges ? 'Lưu cấu hình cột' : 'Không có thay đổi'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export default KanbanColumnsModal
