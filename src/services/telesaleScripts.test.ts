import { describe, expect, it } from 'vitest'
import { defaultScriptsFor, scriptsKeyFor } from './telesaleConfig.service'

describe('kịch bản tư vấn tách theo ERP', () => {
  it('mỗi ERP có file R2 riêng', () => {
    expect(scriptsKeyFor('locnuoc365')).toBe('telesale-scripts/locnuoc365.json')
    expect(scriptsKeyFor('zomzem')).toBe('telesale-scripts/zomzem.json')
    expect(scriptsKeyFor('locnuoc365')).not.toBe(scriptsKeyFor('zomzem'))
  })

  it('locnuoc365 giữ kịch bản cũ, zomzem bắt đầu bộ mới không lẫn nội dung Lọc Nước 365', () => {
    const loc = defaultScriptsFor('locnuoc365')
    const zom = defaultScriptsFor('zomzem')
    expect(loc[0].steps.join(' ')).toContain('Lọc Nước 365')
    expect(zom[0].steps.join(' ')).not.toContain('Lọc Nước 365')
    expect(zom[0].title).toContain('Zomzem')
  })
})
