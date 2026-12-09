import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearStoredAuth,
  ERP_INSTANCES,
  generateIdempotencyKey,
  getActiveErp,
  getCurrentInstanceUrl,
  getStoredToken,
  setActiveErp,
  setStoredToken,
} from './apiClient'

describe('ApiClient & Idempotency Key Tests', () => {
  beforeEach(() => {
    localStorage.clear()
    setActiveErp('locnuoc365')
  })

  it('sinh key luôn bắt đầu với tiền tố sf_', () => {
    const key = generateIdempotencyKey()
    expect(key.startsWith('sf_')).toBe(true)
  })

  it('hai lần gọi liên tiếp luôn sinh ra 2 key duy nhất khác nhau', () => {
    const key1 = generateIdempotencyKey()
    const key2 = generateIdempotencyKey()
    expect(key1).not.toBe(key2)
  })

  it('sinh 100 key ngẫu nhiên không có sự trùng lặp (Zero Collisions)', () => {
    const keys = new Set<string>()
    for (let i = 0; i < 100; i++) {
      keys.add(generateIdempotencyKey())
    }
    expect(keys.size).toBe(100)
  })

  it('chuyển đổi hệ thống độc lập giữa locnuoc365 và zomzem chính xác', () => {
    expect(getActiveErp()).toBe('locnuoc365')
    expect(getCurrentInstanceUrl()).toBe(ERP_INSTANCES.locnuoc365.url)

    setActiveErp('zomzem')
    expect(getActiveErp()).toBe('zomzem')
    expect(getCurrentInstanceUrl()).toBe(ERP_INSTANCES.zomzem.url)

    setStoredToken('zz_token_123')
    expect(getStoredToken()).toBe('zz_token_123')
    expect(localStorage.getItem('salesflow_access_token_zomzem')).toBe('zz_token_123')
    expect(localStorage.getItem('salesflow_access_token')).toBeNull()

    // clearStoredAuth xóa token nhưng vẫn giữ hệ thống đang chọn ở màn Login
    clearStoredAuth()
    expect(getStoredToken()).toBeNull()
    expect(getActiveErp()).toBe('zomzem')
  })
})

