import { ErpSource } from '../types/api'

export interface FaceVerificationPayload {
  /** Ảnh chụp khung hình khuôn mặt từ camera (null nếu trình duyệt không chụp được) */
  image: Blob | null
  userId?: number | string
  username?: string
  erp?: ErpSource
}

export interface FaceVerificationResult {
  success: boolean
  message?: string
}

/**
 * TẠM THỜI: chưa có API đối chiếu khuôn mặt phía Backend nên luôn trả về thành công
 * sau khi quét xong. Khi Backend sẵn sàng, chỉ cần thay thân hàm verifyFace bằng
 * lời gọi API (gửi `image` dạng multipart/form-data) và trả về kết quả thật.
 */
export const FACE_VERIFICATION_AUTO_PASS = true

const AUTO_PASS_DELAY_MS = 600

export interface ManualCheckInPayload {
  /** Mã lỗi camera dẫn tới chấm công thủ công (vd: no_video_frames, camera_not_readable) */
  reasonCode: string
  reasonMessage?: string
  userId?: number | string
  username?: string
  erp?: ErpSource
}

export const faceVerificationService = {
  async verifyFace(payload: FaceVerificationPayload): Promise<FaceVerificationResult> {
    if (FACE_VERIFICATION_AUTO_PASS) {
      void payload
      await new Promise((resolve) => setTimeout(resolve, AUTO_PASS_DELAY_MS))
      return { success: true }
    }

    return { success: false, message: 'Chưa cấu hình API xác thực khuôn mặt.' }
  },

  /**
   * Chấm công thủ công khi camera đã được cấp quyền nhưng bị lỗi phần cứng.
   * TẠM THỜI: chỉ ghi log phía client và trả về thành công. Khi có API, gửi payload này lên
   * Backend để quản lý theo dõi các lượt chấm công không qua khuôn mặt.
   */
  async confirmManualCheckIn(payload: ManualCheckInPayload): Promise<FaceVerificationResult> {
    console.info('[FaceVerification] Chấm công thủ công do lỗi camera:', payload.reasonCode)
    await new Promise((resolve) => setTimeout(resolve, AUTO_PASS_DELAY_MS))
    return { success: true }
  },
}

export default faceVerificationService
