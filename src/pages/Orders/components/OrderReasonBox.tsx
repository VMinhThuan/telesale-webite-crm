import React from 'react'
import { useOrderLuiHuyLogs } from '../../../hooks/useOrders'
import { useEnums } from '../../../hooks/useEnums'
import { OrderDto } from '../../../types/api'
import dayjs from '../../../lib/dayjs'
import { findOrderReason, orderReasonKind } from '../../../utils/orderReason'

const TITLES = { tra_ve: 'Lý do trả về', huy: 'Lý do hủy', sai_may: 'Lý do sai máy' } as const

/** Lý do trả về / hủy của đơn (nhật ký API 11c). Đơn không có nhật ký thì không hiện gì */
export const OrderReasonBox: React.FC<{ order: OrderDto }> = ({ order }) => {
  const kind = orderReasonKind(order)
  const { data: logs, isLoading, isError } = useOrderLuiHuyLogs(order, kind !== null)
  const { traVeNote, huyNote } = useEnums()
  if (!kind) return null

  const found = findOrderReason(logs || [], order)
  if (!found && !isLoading && !isError) return null

  const label =
    found && [...traVeNote, ...huyNote].find((e) => e.code === found.reason)?.label
  const at = found?.at && dayjs(found.at).isValid() ? dayjs(found.at).format('HH:mm · DD/MM/YYYY') : ''

  return (
    <div
      style={{
        margin: '0 18px 14px',
        padding: '9px 12px',
        background: '#fff1f2',
        border: '1px solid #fecdd3',
        borderRadius: '8px',
        fontSize: '12px',
        lineHeight: 1.45,
        color: '#9f1239',
        overflowWrap: 'anywhere',
      }}
    >
      <b>{TITLES[kind]}: </b>
      {found ? label || found.reason : isLoading ? 'Đang tải...' : 'Không tải được, vui lòng thử lại sau.'}
      {found && (found.by || at) && (
        <div style={{ marginTop: '3px', fontSize: '10.5px', color: '#64748b' }}>
          {[found.by, at].filter(Boolean).join(' · ')}
        </div>
      )}
    </div>
  )
}

export default OrderReasonBox
