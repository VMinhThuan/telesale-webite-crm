import { describe, expect, it } from 'vitest'
import { classifyCameraError, isBlackFrame } from './cameraHealth'

const err = (name: string) => Object.assign(new Error(name), { name })

describe('classifyCameraError', () => {
  it('từ chối quyền → permission (không cho chấm công thủ công)', () => {
    expect(classifyCameraError(err('NotAllowedError')).kind).toBe('permission')
    expect(classifyCameraError(err('SecurityError')).kind).toBe('permission')
  })

  it('camera không đọc được sau khi có quyền → hardware', () => {
    expect(classifyCameraError(err('NotReadableError'))).toMatchObject({
      kind: 'hardware',
      code: 'camera_not_readable',
    })
    expect(classifyCameraError(err('AbortError')).kind).toBe('hardware')
  })

  it('không tìm thấy camera: chỉ là hardware khi quyền đã granted', () => {
    expect(classifyCameraError(err('NotFoundError'), 'granted').kind).toBe('hardware')
    expect(classifyCameraError(err('NotFoundError'), 'prompt').kind).toBe('unavailable')
    expect(classifyCameraError(err('NotFoundError'), null).kind).toBe('unavailable')
  })

  it('lỗi không xác định → unavailable', () => {
    expect(classifyCameraError(null).kind).toBe('unavailable')
  })
})

describe('isBlackFrame', () => {
  it('khung hình đen tuyệt đối là camera hỏng', () => {
    expect(isBlackFrame({ average: 0, max: 0 })).toBe(true)
    expect(isBlackFrame({ average: 4, max: 15 })).toBe(true)
  })

  it('phòng tối có nhiễu / có điểm sáng thì không coi là đen', () => {
    expect(isBlackFrame({ average: 6, max: 80 })).toBe(false)
    expect(isBlackFrame({ average: 25, max: 60 })).toBe(false)
  })
})
