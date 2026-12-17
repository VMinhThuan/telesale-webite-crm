import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  LogOut,
  RefreshCw,
  ScanFace,
  ShieldCheck,
} from 'lucide-react'
import authService from '../../services/auth.service'
import { ERP_INSTANCES } from '../../services/apiClient'
import faceVerificationService from '../../services/faceVerification.service'
import { FaceVerificationMethod, useAuthStore } from '../../store/useAuthStore'
import {
  CAMERA_HARDWARE_FAILURES,
  CameraFailure,
  classifyCameraError,
  hasVisibleImage,
  queryCameraPermission,
  waitForVideoFrames,
} from '../../utils/cameraHealth'

/** Thời gian một lượt quét (ms) */
export const FACE_SCAN_DURATION_MS = 3000
/** Thời gian hiển thị trạng thái thành công trước khi vào ứng dụng (ms) */
export const FACE_SCAN_SUCCESS_DELAY_MS = 900
/** Thời gian tối đa chờ camera lên hình sau khi được cấp quyền (ms) */
export const CAMERA_FRAME_TIMEOUT_MS = 5000
const PROGRESS_TICK_MS = 100
const CAPTURE_TIMEOUT_MS = 1500

export type FaceScanStatus =
  | 'requesting'
  | 'checking'
  | 'ready'
  | 'scanning'
  | 'verifying'
  | 'manual-confirming'
  | 'success'
  | 'failed'
  | 'error'

const SCAN_HINTS = [
  'Giữ khuôn mặt nằm trong khung tròn',
  'Nhìn thẳng vào camera',
  'Giữ yên, đang phân tích khuôn mặt...',
]

/**
 * Giữ lại để tương thích: trả về thông báo tiếng Việt cho lỗi camera
 */
export function getCameraErrorMessage(err: unknown): string {
  return classifyCameraError(err).message
}

export const FaceVerificationPage: React.FC = () => {
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const activeErp = useAuthStore((s) => s.activeErp)
  const markFaceVerified = useAuthStore((s) => s.markFaceVerified)
  const userId = user?.id
  const username = user?.username

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const scanTimerRef = useRef<number | null>(null)
  const successTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  const [status, setStatus] = useState<FaceScanStatus>('requesting')
  const [progress, setProgress] = useState(0)
  const [errorMessage, setErrorMessage] = useState('')
  const [cameraFailure, setCameraFailure] = useState<CameraFailure | null>(null)
  const [successMethod, setSuccessMethod] = useState<FaceVerificationMethod>('face')
  const [cameraAttempt, setCameraAttempt] = useState(0)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const stopCamera = useCallback(() => {
    const stream = streamRef.current
    // Gỡ tham chiếu trước khi stop để listener 'ended' không coi đây là lỗi phần cứng
    streamRef.current = null
    stream?.getTracks().forEach((track) => track.stop())
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const clearScanTimer = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current)
      scanTimerRef.current = null
    }
  }, [])

  const failCamera = useCallback(
    (failure: CameraFailure) => {
      clearScanTimer()
      stopCamera()
      setProgress(0)
      setCameraFailure(failure)
      setStatus('error')
    },
    [clearScanTimer, stopCamera],
  )

  // Mở camera khi vào màn hình (và mỗi lần bấm "Thử lại" sau lỗi camera)
  useEffect(() => {
    let cancelled = false
    mountedRef.current = true

    const openCamera = async () => {
      setStatus('requesting')
      setErrorMessage('')
      setCameraFailure(null)
      setProgress(0)

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraFailure({
          kind: 'unavailable',
          code: window.isSecureContext === false ? 'insecure_context' : 'unsupported_browser',
          message:
            window.isSecureContext === false
              ? 'Trình duyệt chỉ cho phép dùng camera trên kết nối bảo mật (https). Vui lòng truy cập hệ thống qua địa chỉ https.'
              : 'Trình duyệt không hỗ trợ camera. Vui lòng dùng Google Chrome hoặc Microsoft Edge bản mới nhất.',
        })
        setStatus('error')
        return
      }

      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        })
      } catch (err) {
        if (cancelled) return
        const name = (err as { name?: string } | null)?.name
        const permission =
          name === 'NotFoundError' || name === 'OverconstrainedError'
            ? await queryCameraPermission()
            : null
        if (cancelled) return
        setCameraFailure(classifyCameraError(err, permission))
        setStatus('error')
        return
      }

      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      streamRef.current = stream

      // Camera bị rút / ngừng hoạt động bất kỳ lúc nào trước khi xác thực xong
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener?.('ended', () => {
          if (!cancelled && streamRef.current === stream) {
            failCamera(CAMERA_HARDWARE_FAILURES.trackEnded)
          }
        })
      })

      // Quyền đã được cấp: kiểm tra camera có thực sự lên hình không
      setStatus('checking')
      const video = videoRef.current
      if (!video) return
      video.srcObject = stream
      await video.play().catch(() => undefined)

      const hasFrames = await waitForVideoFrames(video, CAMERA_FRAME_TIMEOUT_MS)
      if (cancelled || streamRef.current !== stream) return
      if (!hasFrames) {
        failCamera(CAMERA_HARDWARE_FAILURES.noFrames)
        return
      }

      const visible = await hasVisibleImage(video)
      if (cancelled || streamRef.current !== stream) return
      if (!visible) {
        failCamera(CAMERA_HARDWARE_FAILURES.blackFrames)
        return
      }

      setStatus('ready')
    }

    void openCamera()

    return () => {
      cancelled = true
      clearScanTimer()
      stopCamera()
    }
  }, [cameraAttempt, clearScanTimer, stopCamera, failCamera])

  // Dọn dẹp toàn bộ timer khi rời màn hình
  useEffect(() => {
    return () => {
      mountedRef.current = false
      clearScanTimer()
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current)
      }
    }
  }, [clearScanTimer])

  const completeVerification = useCallback(
    (method: FaceVerificationMethod) => {
      setSuccessMethod(method)
      setStatus('success')
      stopCamera()
      successTimerRef.current = window.setTimeout(() => {
        markFaceVerified(method)
      }, FACE_SCAN_SUCCESS_DELAY_MS)
    },
    [markFaceVerified, stopCamera],
  )

  /**
   * Chụp 1 khung hình hiện tại của camera thành ảnh JPEG để gửi đi xác thực
   */
  const captureFrame = useCallback(async (): Promise<Blob | null> => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return null
    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      // Không để việc chụp ảnh làm treo luồng xác thực (toBlob có thể không bao giờ gọi lại)
      return await new Promise<Blob | null>((resolve) => {
        const timeoutId = window.setTimeout(() => resolve(null), CAPTURE_TIMEOUT_MS)
        canvas.toBlob(
          (blob) => {
            window.clearTimeout(timeoutId)
            resolve(blob)
          },
          'image/jpeg',
          0.85,
        )
      })
    } catch {
      return null
    }
  }, [])

  const finishScan = useCallback(async () => {
    setStatus('verifying')
    const image = await captureFrame()

    try {
      const result = await faceVerificationService.verifyFace({
        image,
        userId,
        username,
        erp: activeErp,
      })
      if (!mountedRef.current) return

      if (result.success) {
        completeVerification('face')
      } else {
        setErrorMessage(result.message || 'Không nhận diện được khuôn mặt. Vui lòng quét lại.')
        setStatus('failed')
      }
    } catch {
      if (!mountedRef.current) return
      setErrorMessage('Lỗi kết nối khi xác thực khuôn mặt. Vui lòng quét lại.')
      setStatus('failed')
    }
  }, [activeErp, captureFrame, completeVerification, userId, username])

  const startScan = useCallback(() => {
    if (!streamRef.current) return
    clearScanTimer()
    setErrorMessage('')
    setProgress(0)
    setStatus('scanning')

    const startedAt = Date.now()
    scanTimerRef.current = window.setInterval(() => {
      // Camera bị ngắt giữa chừng (rút webcam, ứng dụng khác chiếm quyền)
      const track = streamRef.current?.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') {
        failCamera(CAMERA_HARDWARE_FAILURES.trackEnded)
        return
      }

      const next = Math.min(100, Math.round(((Date.now() - startedAt) / FACE_SCAN_DURATION_MS) * 100))
      setProgress(next)
      if (next >= 100) {
        clearScanTimer()
        void finishScan()
      }
    }, PROGRESS_TICK_MS)
  }, [clearScanTimer, failCamera, finishScan])

  /**
   * Chấm công thủ công: CHỈ khả dụng khi camera đã được cấp quyền nhưng lỗi phần cứng
   */
  const handleManualCheckIn = async () => {
    if (!cameraFailure || cameraFailure.kind !== 'hardware') return
    setStatus('manual-confirming')
    try {
      const result = await faceVerificationService.confirmManualCheckIn({
        reasonCode: cameraFailure.code,
        reasonMessage: cameraFailure.message,
        userId,
        username,
        erp: activeErp,
      })
      if (!mountedRef.current) return
      if (result.success) {
        completeVerification('manual')
      } else {
        setStatus('error')
      }
    } catch {
      if (!mountedRef.current) return
      setStatus('error')
    }
  }

  const handleRetryCamera = () => {
    setCameraAttempt((n) => n + 1)
  }

  const handleLogout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    clearScanTimer()
    stopCamera()
    try {
      await authService.logout()
    } catch {
      // Luôn đăng xuất phía client dù API lỗi
    } finally {
      useAuthStore.getState().logout()
      queryClient.clear()
    }
  }

  const hint =
    status === 'scanning'
      ? SCAN_HINTS[Math.min(SCAN_HINTS.length - 1, Math.floor((progress / 100) * SCAN_HINTS.length))]
      : null

  const erpName = ERP_INSTANCES[activeErp]?.name || 'hệ thống'
  const isCameraBroken = cameraFailure?.kind === 'hardware'
  const showManualOption =
    (status === 'error' || status === 'manual-confirming') && isCameraBroken
  const showVideo = status !== 'error' && status !== 'manual-confirming'
  const ringClass =
    status === 'success'
      ? 'is-success'
      : status === 'failed'
        ? 'is-failed'
        : status === 'scanning' || status === 'verifying'
          ? 'is-scanning'
          : ''

  // Vòng tiến độ SVG quanh khung camera
  const RADIUS = 142
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS
  const ringProgress = status === 'verifying' || status === 'success' ? 100 : progress

  return (
    <div className="face-scan-page">
      <div className="face-scan-card" role="main" aria-labelledby="face-scan-title">
        <header className="face-scan-header">
          <img src="/logo-thayloitainha.webp" alt="Thay Lõi Tại Nhà" className="face-scan-logo" />
          <button
            type="button"
            className="face-scan-logout"
            onClick={handleLogout}
            disabled={isLoggingOut}
          >
            <LogOut size={15} />
            {isLoggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}
          </button>
        </header>

        <div className="face-scan-title-block">
          <span className="face-scan-badge">
            <ShieldCheck size={14} /> Bước bắt buộc sau đăng nhập
          </span>
          <h1 id="face-scan-title">Xác thực khuôn mặt</h1>
          <p>
            Xin chào <b>{user?.name || user?.username || 'bạn'}</b>, vui lòng quét khuôn mặt bằng
            camera để bắt đầu làm việc trên {erpName}.
          </p>
        </div>

        <div className={`face-scan-stage ${ringClass}`}>
          <svg className="face-scan-ring" viewBox="0 0 300 300" aria-hidden="true">
            <circle className="face-scan-ring-track" cx="150" cy="150" r={RADIUS} />
            <circle
              className="face-scan-ring-progress"
              cx="150"
              cy="150"
              r={RADIUS}
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - ringProgress / 100)}
            />
          </svg>

          <div className="face-scan-viewport">
            <video
              ref={videoRef}
              className="face-scan-video"
              autoPlay
              muted
              playsInline
              aria-label="Hình ảnh camera"
              style={{ visibility: showVideo ? 'visible' : 'hidden' }}
            />

            {(status === 'requesting' || status === 'checking') && (
              <div className="face-scan-overlay">
                <Loader2 size={30} className="face-scan-spin" />
                <span>{status === 'requesting' ? 'Đang mở camera...' : 'Đang kiểm tra camera...'}</span>
              </div>
            )}

            {(status === 'error' || status === 'manual-confirming') && (
              <div className="face-scan-overlay is-error">
                {isCameraBroken ? <CameraOff size={34} /> : <Camera size={34} />}
                <span>{isCameraBroken ? 'Camera không hoạt động' : 'Camera chưa sẵn sàng'}</span>
              </div>
            )}

            {(status === 'scanning' || status === 'verifying') && <div className="face-scan-line" />}

            {status === 'success' && (
              <div className="face-scan-overlay is-success">
                {successMethod === 'manual' ? <ClipboardCheck size={52} /> : <CheckCircle2 size={56} />}
              </div>
            )}
          </div>
        </div>

        <div className="face-scan-status" aria-live="polite">
          {status === 'requesting' && <span>Vui lòng cho phép trình duyệt sử dụng camera.</span>}
          {status === 'checking' && <span>Đã có quyền camera, đang kiểm tra hình ảnh...</span>}
          {status === 'ready' && (
            <span>Đưa khuôn mặt vào giữa khung tròn, đủ ánh sáng, không đeo khẩu trang.</span>
          )}
          {status === 'scanning' && (
            <span>
              <b>{progress}%</b> · {hint}
            </span>
          )}
          {status === 'verifying' && (
            <span>
              <Loader2 size={15} className="face-scan-spin" /> Đang xác thực khuôn mặt...
            </span>
          )}
          {status === 'manual-confirming' && (
            <span>
              <Loader2 size={15} className="face-scan-spin" /> Đang ghi nhận chấm công thủ công...
            </span>
          )}
          {status === 'success' && (
            <span className="is-success">
              <CheckCircle2 size={16} />
              {successMethod === 'manual'
                ? 'Đã ghi nhận chấm công thủ công! Đang vào hệ thống...'
                : 'Xác thực thành công! Đang vào hệ thống...'}
            </span>
          )}
          {status === 'failed' && (
            <span className="is-error" role="alert">
              <AlertCircle size={16} /> {errorMessage}
            </span>
          )}
          {status === 'error' && cameraFailure && (
            <span className="is-error" role="alert">
              <AlertCircle size={16} /> {cameraFailure.message}
            </span>
          )}
        </div>

        {showManualOption && (
          <div className="face-scan-manual-note">
            Camera đã được cấp quyền nhưng không hoạt động. Bạn có thể thử mở lại camera hoặc{' '}
            <b>xác nhận chấm công thủ công</b> để tiếp tục. Lượt chấm công thủ công sẽ được ghi
            nhận để quản lý kiểm tra.
          </div>
        )}

        <div className="face-scan-actions">
          {status === 'ready' && (
            <button type="button" className="face-scan-primary" onClick={startScan}>
              <ScanFace size={18} /> Bắt đầu quét
            </button>
          )}
          {status === 'failed' && (
            <button type="button" className="face-scan-primary" onClick={startScan}>
              <RefreshCw size={17} /> Quét lại
            </button>
          )}
          {showManualOption && (
            <button
              type="button"
              className="face-scan-primary is-manual"
              onClick={handleManualCheckIn}
              disabled={status === 'manual-confirming'}
            >
              {status === 'manual-confirming' ? (
                <Loader2 size={17} className="face-scan-spin" />
              ) : (
                <ClipboardCheck size={18} />
              )}
              Xác nhận chấm công
            </button>
          )}
          {(status === 'error' || status === 'manual-confirming') && (
            <button
              type="button"
              className={isCameraBroken ? 'face-scan-secondary' : 'face-scan-primary'}
              onClick={handleRetryCamera}
              disabled={status === 'manual-confirming'}
            >
              <RefreshCw size={17} /> Thử mở lại camera
            </button>
          )}
          {(status === 'requesting' ||
            status === 'checking' ||
            status === 'scanning' ||
            status === 'verifying') && (
            <button type="button" className="face-scan-primary" disabled>
              <Loader2 size={17} className="face-scan-spin" />
              {status === 'requesting' || status === 'checking' ? 'Đang mở camera' : 'Đang quét...'}
            </button>
          )}
        </div>

        <p className="face-scan-footnote">
          Hình ảnh chỉ dùng để xác thực danh tính nhân viên khi đăng nhập.
        </p>
      </div>
    </div>
  )
}

export default FaceVerificationPage
