import React from 'react'
import { FaceVerificationPage } from '../../pages/FaceVerification'
import { useAuthStore } from '../../store/useAuthStore'

export interface FaceVerificationGateProps {
  children: React.ReactElement
}

/**
 * Chốt chặn sau đăng nhập: bắt buộc quét khuôn mặt thành công trong phiên đăng nhập hiện tại
 * mới được vào ứng dụng. Đặt bên trong ProtectedRoute và bọc ngoài AppShell, nên khi chưa
 * xác thực sẽ không khởi tạo SIP, không tải dữ liệu nghiệp vụ.
 */
export const FaceVerificationGate: React.FC<FaceVerificationGateProps> = ({ children }) => {
  const isFaceVerified = useAuthStore((s) => Boolean(s.faceVerifiedAt))

  if (!isFaceVerified) {
    return <FaceVerificationPage />
  }

  return children
}

export default FaceVerificationGate
