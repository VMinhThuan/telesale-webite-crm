/**
 * Các tiện ích chẩn đoán tình trạng camera cho màn xác thực khuôn mặt.
 *
 * QUY TẮC CHẤM CÔNG THỦ CÔNG:
 * Chỉ cho phép "Xác nhận chấm công" thủ công khi camera ĐÃ ĐƯỢC CẤP QUYỀN nhưng không hiển thị
 * được hình ảnh do lỗi phần cứng (hỏng cam, driver lỗi, bị ứng dụng khác chiếm, rút cam giữa chừng,
 * chỉ trả về khung hình đen...). Trường hợp người dùng TỪ CHỐI quyền camera hoặc trình duyệt
 * không hỗ trợ thì KHÔNG cho chấm công thủ công: phải cấp quyền / đổi trình duyệt.
 */

/**
 * - permission: người dùng chặn quyền camera → bắt buộc cấp quyền, không cho thủ công
 * - hardware: đã có quyền nhưng camera không lên hình → cho phép chấm công thủ công
 * - unavailable: trình duyệt không hỗ trợ / không phải https / chưa từng cấp quyền mà không thấy cam
 */
export type CameraFailureKind = 'permission' | 'hardware' | 'unavailable'

export interface CameraFailure {
  kind: CameraFailureKind
  /** Mã lỗi ngắn gọn để ghi nhận lý do chấm công thủ công */
  code: string
  message: string
}

export const CAMERA_HARDWARE_FAILURES = {
  noFrames: {
    kind: 'hardware',
    code: 'no_video_frames',
    message:
      'Camera đã được cấp quyền nhưng không hiển thị hình ảnh (có thể camera bị hỏng hoặc lỗi driver).',
  },
  blackFrames: {
    kind: 'hardware',
    code: 'black_frames',
    message:
      'Camera đã được cấp quyền nhưng chỉ hiển thị màn hình đen (có thể bị che ống kính hoặc camera bị hỏng).',
  },
  trackEnded: {
    kind: 'hardware',
    code: 'track_ended',
    message: 'Mất kết nối camera (camera bị rút ra hoặc ngừng hoạt động). Vui lòng kiểm tra webcam.',
  },
} as const satisfies Record<string, CameraFailure>

/**
 * Kiểm tra quyền camera qua Permissions API. Trả về null nếu trình duyệt không hỗ trợ truy vấn.
 */
export async function queryCameraPermission(): Promise<PermissionState | null> {
  try {
    if (!navigator.permissions?.query) return null
    const result = await navigator.permissions.query({ name: 'camera' as PermissionName })
    return result.state
  } catch {
    return null
  }
}

/**
 * Phân loại lỗi getUserMedia.
 * @param permissionState trạng thái quyền camera (nếu biết) để phân biệt "không có cam" và "cam hỏng"
 */
export function classifyCameraError(
  err: unknown,
  permissionState: PermissionState | null = null,
): CameraFailure {
  const name = (err as { name?: string } | null)?.name || ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return {
        kind: 'permission',
        code: 'permission_denied',
        message:
          'Bạn đã chặn quyền truy cập camera. Hãy bấm biểu tượng camera trên thanh địa chỉ, chọn "Cho phép" rồi thử lại.',
      }
    case 'NotReadableError':
    case 'AbortError':
      // Trình duyệt chỉ báo lỗi này SAU khi đã được cấp quyền → lỗi phần cứng / bị chiếm dụng
      return {
        kind: 'hardware',
        code: 'camera_not_readable',
        message:
          'Camera đã được cấp quyền nhưng không mở được (camera bị hỏng hoặc đang bị ứng dụng khác như Zoom, Teams, Zalo sử dụng).',
      }
    case 'NotFoundError':
    case 'OverconstrainedError':
      if (permissionState === 'granted') {
        return {
          kind: 'hardware',
          code: 'camera_not_found_after_granted',
          message:
            'Camera đã được cấp quyền nhưng hiện không nhận được thiết bị (camera bị hỏng hoặc lỏng kết nối).',
        }
      }
      return {
        kind: 'unavailable',
        code: 'camera_not_found',
        message: 'Không tìm thấy camera trên máy tính. Hãy kết nối webcam rồi thử lại.',
      }
    default:
      return {
        kind: 'unavailable',
        code: 'camera_unknown_error',
        message: 'Không thể mở camera. Vui lòng thử lại hoặc liên hệ IT.',
      }
  }
}

/**
 * Chờ video nhận được khung hình đầu tiên. Trả về false nếu quá thời gian mà vẫn không có hình.
 */
export function waitForVideoFrames(video: HTMLVideoElement, timeoutMs: number): Promise<boolean> {
  const hasFrames = () => video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2

  if (hasFrames()) return Promise.resolve(true)

  return new Promise((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      window.clearInterval(pollId)
      video.removeEventListener('loadeddata', onData)
      resolve(ok)
    }
    const onData = () => {
      if (hasFrames()) finish(true)
    }
    const pollId = window.setInterval(onData, 200)
    const timeoutId = window.setTimeout(() => finish(hasFrames()), timeoutMs)
    video.addEventListener('loadeddata', onData)
  })
}

export interface FrameBrightness {
  average: number
  max: number
}

/**
 * Đo độ sáng trung bình và lớn nhất của khung hình hiện tại (thu nhỏ để xử lý nhanh).
 * Trả về null nếu không đo được (trình duyệt không hỗ trợ canvas, video chưa có hình...).
 */
export function measureFrameBrightness(video: HTMLVideoElement): FrameBrightness | null {
  try {
    if (!video.videoWidth || !video.videoHeight) return null
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 48
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let sum = 0
    let max = 0
    const pixels = data.length / 4
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      sum += luma
      if (luma > max) max = luma
    }
    return { average: sum / pixels, max }
  } catch {
    return null
  }
}

/**
 * Khung hình được coi là "đen hoàn toàn" (camera hỏng / bị che kín) khi gần như không có điểm sáng nào.
 * Phòng tối bình thường vẫn có nhiễu và vài điểm sáng nên không bị coi là đen.
 */
export function isBlackFrame(b: FrameBrightness): boolean {
  return b.average < 8 && b.max < 24
}

/**
 * Lấy mẫu vài khung hình liên tiếp; chỉ kết luận camera hỏng khi TẤT CẢ mẫu đều đen.
 * Trả về true nếu camera bình thường hoặc không đo được.
 */
export async function hasVisibleImage(
  video: HTMLVideoElement,
  samples = 3,
  intervalMs = 400,
): Promise<boolean> {
  let measured = 0
  for (let i = 0; i < samples; i++) {
    if (i > 0) await new Promise((r) => window.setTimeout(r, intervalMs))
    const b = measureFrameBrightness(video)
    if (!b) continue
    measured++
    if (!isBlackFrame(b)) return true
  }
  return measured === 0
}
