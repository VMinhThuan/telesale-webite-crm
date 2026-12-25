import React, { useMemo, useRef, useState } from 'react'
import { CalendarCheck, Clock3, FileText, RotateCcw, X } from 'lucide-react'
import { useBranchSlots } from '../../../hooks/useOrders'
import { useEnums } from '../../../hooks/useEnums'
import { useSaveCallResultMutation } from '../../../hooks/useTelesale'
import { generateIdempotencyKey } from '../../../services/apiClient'
import { BranchSlotDto, ErpSource, OrderDto, SaveCallResultPayload } from '../../../types/api'
import dayjs from '../../../lib/dayjs'
import { formatVND } from '../../../utils/formatters'
import { notify } from '../../../utils/notify'

export interface RebookBranchOption {
  id: number
  name: string
  source_erp: ErpSource
}

interface OrderRebookModalProps {
  order: OrderDto
  branches: RebookBranchOption[]
  fallbackErp: ErpSource
  onClose: () => void
}

const labelStyle: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 600,
  color: '#475569',
  display: 'block',
  marginBottom: '5px',
}

const controlStyle: React.CSSProperties = {
  width: '100%',
  height: '36px',
  border: '1px solid #dce5f0',
  borderRadius: '6px',
  padding: '0 8px',
  fontSize: '12px',
  color: '#334155',
  background: '#fff',
  boxSizing: 'border-box',
}

const Req = () => <b style={{ color: '#e11d48' }}>*</b>

/**
 * Form "Lên lại đơn hàng": tạo đơn mới cho khách của đơn đang chọn
 * (cùng luồng chốt đơn của Telesale: API 18 result = closed). Không đụng tới đơn cũ.
 */
export const OrderRebookModal: React.FC<OrderRebookModalProps> = ({
  order,
  branches,
  fallbackErp,
  onClose,
}) => {
  const orderErp = order.source_erp || fallbackErp
  const {
    services: serviceOptions,
    doCanMang: doCanMangOptions,
    machineProblems: machineProblemOptions,
    moreRequest: moreRequestOptions,
  } = useEnums()
  const saveMutation = useSaveCallResultMutation()

  const branchOptions = useMemo(() => {
    const sameErp = branches.filter((b) => b.source_erp === orderErp)
    return sameErp.length > 0 ? sameErp : branches
  }, [branches, orderErp])

  const [branchId, setBranchId] = useState<number>(
    () =>
      branchOptions.find((b) => b.id === order.branch_id)?.id ??
      order.branch_id ??
      branchOptions[0]?.id ??
      0,
  )
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [slotId, setSlotId] = useState<number | undefined>(undefined)
  const [services, setServices] = useState<string[]>([])
  const [serviceSearch, setServiceSearch] = useState('')
  const [doCanMang, setDoCanMang] = useState<string[]>([])
  const [machineProblem, setMachineProblem] = useState('')
  const [otherMachineProblem, setOtherMachineProblem] = useState('')
  const [moreRequest, setMoreRequest] = useState('')
  const [otherMoreRequest, setOtherMoreRequest] = useState('')
  const [note, setNote] = useState('')

  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey())
  const submittingRef = useRef(false)

  const { data: rawSlots = [], isLoading: isLoadingSlots } = useBranchSlots(branchId, date, date, {
    enabled: Boolean(date) && Boolean(branchId),
    source_erp: orderErp,
  })
  const slots: BranchSlotDto[] = useMemo(() => {
    if (Array.isArray(rawSlots)) return rawSlots
    if (Array.isArray((rawSlots as any)?.items)) return (rawSlots as any).items
    return []
  }, [rawSlots])

  const filteredServices = useMemo(() => {
    const list = serviceOptions || []
    const s = serviceSearch.toLowerCase().trim()
    if (!s) return list
    return list.filter(
      (srv) => srv.label.toLowerCase().includes(s) || srv.code.toLowerCase().includes(s),
    )
  }, [serviceOptions, serviceSearch])

  const toggle = (list: string[], setList: (v: string[]) => void, code: string) =>
    setList(list.includes(code) ? list.filter((c) => c !== code) : [...list, code])

  const handleSubmit = async () => {
    if (submittingRef.current) return
    if (!order.customer_id) {
      notify('Thiếu customer_id - chưa lên đơn được')
      return
    }
    if (!branchId) {
      notify('Vui lòng chọn chi nhánh thực hiện đơn hàng.')
      return
    }
    if (!date) {
      notify('Vui lòng chọn ngày hẹn.')
      return
    }
    if (dayjs(date).isBefore(dayjs().startOf('day'))) {
      notify('Ngày hẹn không được ở trong quá khứ. Vui lòng chọn từ hôm nay trở đi.')
      return
    }
    if (!time && !slotId) {
      notify('Vui lòng chọn giờ hẹn hoặc ca hẹn.')
      return
    }
    if (services.length === 0) {
      notify('Vui lòng chọn ít nhất một gói dịch vụ.')
      return
    }

    const payload: SaveCallResultPayload = {
      result: 'closed',
      note: note.trim() || undefined,
      ngay_hen_khach: date,
      gio_hen_khach: time,
      slot_id: slotId,
      branch_id: branchId,
      services,
      do_can_mang: doCanMang,
    }
    if (machineProblem) {
      payload.machine_problem = machineProblem
      if (machineProblem === 'Khác' && otherMachineProblem.trim()) {
        payload.other_machine_problem = otherMachineProblem.trim()
      }
    }
    if (moreRequest) {
      payload.more_request = moreRequest
      if (moreRequest === 'Khác' && otherMoreRequest.trim()) {
        payload.other_more_request = otherMoreRequest.trim()
      }
    }

    submittingRef.current = true
    try {
      await saveMutation.mutateAsync({
        customerId: order.customer_id,
        payload,
        idempotencyKey: idempotencyKeyRef.current,
        source_erp: orderErp,
      })
      onClose()
    } catch (err: any) {
      if (err?.status === 409) {
        notify('Yêu cầu đang được xử lý hoặc khách hàng đang có đơn chưa hoàn tất.')
      } else if (err?.status === 422) {
        notify(err.message || 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại thông tin.')
      }
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Lên lại đơn hàng"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.45)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saveMutation.isPending) onClose()
      }}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '520px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 20px 50px rgba(15,23,42,0.25)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            padding: '16px 18px 10px',
            borderBottom: '1px solid #eef2f7',
          }}
        >
          <div>
            <p className="eyebrow" style={{ margin: 0 }}>
              LÊN LẠI ĐƠN HÀNG
            </p>
            <h2 style={{ margin: '2px 0 0', fontSize: '17px' }}>
              {order.ten_khach_hang}
              <span style={{ color: '#64748b', fontSize: '12px', fontWeight: 500 }}>
                {' '}
                · {order.sdt_masked} · từ đơn {order.ord_code}
              </span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="icon-button"
            disabled={saveMutation.isPending}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '14px 18px', overflowY: 'auto', display: 'grid', gap: '12px' }}>
          <div>
            <label style={labelStyle} htmlFor="rebook-branch">
              Chi nhánh thực hiện đơn hàng <Req />:
            </label>
            <select
              id="rebook-branch"
              value={branchId}
              onChange={(e) => {
                setBranchId(Number(e.target.value))
                setSlotId(undefined)
              }}
              style={controlStyle}
            >
              {!branchOptions.some((b) => b.id === branchId) && (
                <option value={branchId}>{order.chi_nhanh || `Chi nhánh #${branchId}`}</option>
              )}
              {branchOptions.map((b) => (
                <option key={`${b.source_erp}-${b.id}`} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="appointment-fields" style={{ padding: 0 }}>
            <label>
              Ngày hẹn <Req />
              <span>
                <CalendarCheck size={16} />
                <input
                  type="date"
                  value={date}
                  min={dayjs().format('YYYY-MM-DD')}
                  onChange={(e) => {
                    setDate(e.target.value)
                    setSlotId(undefined)
                  }}
                />
              </span>
            </label>
            <label>
              Giờ hẹn <Req />
              <span>
                <Clock3 size={16} />
                <input
                  type="time"
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value)
                    setSlotId(undefined)
                  }}
                />
              </span>
            </label>
          </div>

          {date && (
            <div>
              <label style={labelStyle}>Ca KTV còn trống (bấm để chọn, không bắt buộc):</label>
              {isLoadingSlots ? (
                <div style={{ fontSize: '11px', color: '#64748b' }}>Đang kiểm tra ca hẹn...</div>
              ) : slots.length === 0 ? (
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                  Chi nhánh không có ca cố định trong ngày này, hãy nhập giờ hẹn ở trên.
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))',
                    gap: '6px',
                    maxHeight: '130px',
                    overflowY: 'auto',
                  }}
                >
                  {slots.map((slot) => {
                    const available = slot.con_trong > 0 && !slot.is_expired && !slot.is_inactive
                    const selected = slotId === slot.slot_id
                    return (
                      <button
                        key={slot.slot_id}
                        type="button"
                        disabled={!available}
                        onClick={() => {
                          if (selected) {
                            setSlotId(undefined)
                          } else {
                            setSlotId(slot.slot_id)
                            setTime(slot.slot_time)
                          }
                        }}
                        style={{
                          padding: '5px 4px',
                          borderRadius: '6px',
                          border: '1px solid',
                          borderColor: selected ? '#16a34a' : available ? '#86efac' : '#e2e8f0',
                          background: selected ? '#dcfce7' : available ? '#f0fdf4' : '#f1f5f9',
                          color: available ? '#15803d' : '#94a3b8',
                          cursor: available ? 'pointer' : 'not-allowed',
                          fontSize: '12px',
                          fontWeight: selected ? 700 : 600,
                        }}
                      >
                        {slot.slot_time}
                        <div style={{ fontSize: '9px', fontWeight: 500 }}>
                          {available ? `Còn ${slot.con_trong}` : slot.is_expired ? 'Quá giờ' : 'Hết chỗ'}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <div>
            <label style={labelStyle}>
              Gói dịch vụ ({services.length} đã chọn) <Req />:
            </label>
            <input
              type="text"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              placeholder="🔍 Tìm nhanh gói dịch vụ hoặc lõi lọc..."
              style={{ ...controlStyle, marginBottom: '6px', padding: '0 10px' }}
            />
            <div style={{ display: 'grid', gap: '5px', maxHeight: '180px', overflowY: 'auto' }}>
              {filteredServices.map((srv) => {
                const checked = services.includes(srv.code)
                return (
                  <label
                    key={srv.code}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '7px 10px',
                      border: '1px solid #e2e8f0',
                      borderRadius: '6px',
                      fontSize: '12px',
                      cursor: 'pointer',
                      background: checked ? '#f0fdf4' : '#fff',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(services, setServices, srv.code)}
                      />
                      <span style={{ fontWeight: checked ? 600 : 400 }}>{srv.label}</span>
                    </span>
                    {srv.price ? (
                      <b style={{ whiteSpace: 'nowrap', marginLeft: '8px' }}>{formatVND(srv.price)}</b>
                    ) : (
                      <span style={{ color: '#16a34a', marginLeft: '8px', fontWeight: 600 }}>
                        Miễn phí
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
          </div>

          <div>
            <label style={labelStyle}>Đồ / Thiết bị KTV cần mang ({doCanMang.length}):</label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '5px',
                maxHeight: '140px',
                overflowY: 'auto',
              }}
            >
              {(doCanMangOptions || []).map((item) => {
                const checked = doCanMang.includes(item.code)
                return (
                  <label
                    key={item.code}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 8px',
                      borderRadius: '5px',
                      border: '1px solid #e2e8f0',
                      background: checked ? '#eff6ff' : '#fff',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(doCanMang, setDoCanMang, item.code)}
                    />
                    <span>{item.label}</span>
                  </label>
                )
              })}
            </div>
          </div>

          <div>
            <label style={labelStyle} htmlFor="rebook-machine">
              Tình trạng lỗi máy (nếu có):
            </label>
            <select
              id="rebook-machine"
              value={machineProblem}
              onChange={(e) => setMachineProblem(e.target.value)}
              style={controlStyle}
            >
              <option value="">-- Máy hoạt động bình thường --</option>
              {(machineProblemOptions || []).map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
            {machineProblem === 'Khác' && (
              <input
                type="text"
                value={otherMachineProblem}
                onChange={(e) => setOtherMachineProblem(e.target.value)}
                placeholder="Nhập mô tả lỗi máy khác..."
                style={{ ...controlStyle, marginTop: '5px', padding: '0 8px' }}
              />
            )}
          </div>

          <div>
            <label style={labelStyle} htmlFor="rebook-more">
              Yêu cầu kỹ thuật viên (more_request):
            </label>
            <select
              id="rebook-more"
              value={moreRequest}
              onChange={(e) => setMoreRequest(e.target.value)}
              style={controlStyle}
            >
              <option value="">-- Không có yêu cầu đặc biệt --</option>
              {(moreRequestOptions || []).map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
            {moreRequest === 'Khác' && (
              <input
                type="text"
                value={otherMoreRequest}
                onChange={(e) => setOtherMoreRequest(e.target.value)}
                placeholder="Nhập yêu cầu thêm khác..."
                style={{ ...controlStyle, marginTop: '5px', padding: '0 8px' }}
              />
            )}
          </div>

          <label className="field-label">
            <FileText size={15} /> Ghi chú cuộc gọi
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Nhập ghi chú hoặc yêu cầu của khách hàng..."
            />
          </label>
        </div>

        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid #eef2f7',
            display: 'flex',
            gap: '10px',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            className="return-order"
            style={{ width: 'auto', padding: '0 18px' }}
            onClick={onClose}
            disabled={saveMutation.isPending}
          >
            Hủy
          </button>
          <button
            type="button"
            className="save-result"
            style={{ width: 'auto', padding: '0 22px' }}
            onClick={handleSubmit}
            disabled={saveMutation.isPending}
          >
            <RotateCcw size={16} />
            {saveMutation.isPending ? 'Đang tạo đơn...' : 'Lên đơn hàng'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default OrderRebookModal
