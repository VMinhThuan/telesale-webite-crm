import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../store/useAuthStore'
import {
  CAMERA_FRAME_TIMEOUT_MS,
  FACE_SCAN_DURATION_MS,
  FACE_SCAN_SUCCESS_DELAY_MS,
} from '../../pages/FaceVerification'
import { FaceVerificationGate } from './FaceVerificationGate'

const stopTrack = vi.fn()

type FakeTrack = {
  stop: () => void
  readyState: 'live' | 'ended'
  addEventListener: (type: string, cb: () => void) => void
  fire: (type: string) => void
}

function createFakeStream(readyState: 'live' | 'ended' = 'live') {
  const listeners: Record<string, Array<() => void>> = {}
  const track: FakeTrack = {
    stop: stopTrack,
    readyState,
    addEventListener: (type, cb) => {
      ;(listeners[type] ||= []).push(cb)
    },
    fire: (type) => listeners[type]?.forEach((cb) => cb()),
  }
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream
  return { stream, track }
}

/** Giả lập kích thước khung hình video (camera có lên hình hay không) */
function mockVideoFrames(hasFrames: boolean) {
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(hasFrames ? 640 : 0)
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(hasFrames ? 480 : 0)
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(hasFrames ? 4 : 0)
}

/** Giả lập độ sáng điểm ảnh của khung hình (luma) */
function mockFramePixels(value: number) {
  const data = new Uint8ClampedArray(64 * 48 * 4).fill(value)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    getImageData: () => ({ data }),
  } as unknown as CanvasRenderingContext2D)
}

function renderGate() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <FaceVerificationGate>
        <div>Nội dung ứng dụng</div>
      </FaceVerificationGate>
    </QueryClientProvider>,
  )
}

/** Chạy timer giả + chờ các promise hoàn tất */
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** Đợi camera mở xong và qua bước kiểm tra hình ảnh (lấy mẫu 3 khung hình) */
const openCamera = () => advance(1000)

describe('FaceVerificationGate', () => {
  const getUserMedia = vi.fn()
  const queryPermission = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    stopTrack.mockClear()
    getUserMedia.mockReset()
    getUserMedia.mockImplementation(async () => createFakeStream().stream)
    queryPermission.mockReset()
    queryPermission.mockResolvedValue({ state: 'prompt' })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    })
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: queryPermission },
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    mockVideoFrames(true)
    mockFramePixels(120)
    useAuthStore.setState({
      token: 'fake-token',
      user: { id: 7, name: 'Nguyễn Văn A', username: 'nva', role: 'Telesale' },
      isAuthenticated: true,
      faceVerifiedAt: null,
      faceVerificationMethod: null,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('chưa quét khuôn mặt: chặn nội dung ứng dụng và hiện màn quét', async () => {
    renderGate()
    await openCamera()

    expect(screen.queryByText('Nội dung ứng dụng')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Xác thực khuôn mặt' })).toBeInTheDocument()
    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({ audio: false, video: expect.any(Object) }),
    )
    expect(screen.getByRole('button', { name: /Bắt đầu quét/ })).toBeInTheDocument()
  })

  it('đã quét thành công trong phiên: cho vào ứng dụng, không mở camera', () => {
    useAuthStore.setState({ faceVerifiedAt: new Date().toISOString() })
    renderGate()

    expect(screen.getByText('Nội dung ứng dụng')).toBeInTheDocument()
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('quét xong: tự động pass, tắt camera và mở khóa ứng dụng', async () => {
    renderGate()
    await openCamera()

    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu quét/ }))
    expect(screen.getByRole('button', { name: /Đang quét/ })).toBeDisabled()

    await advance(FACE_SCAN_DURATION_MS + 200)
    // Chụp ảnh (tối đa 1,5s) + xác thực giả lập
    await advance(2500)

    expect(screen.getByText(/Xác thực thành công/)).toBeInTheDocument()
    expect(stopTrack).toHaveBeenCalled()
    expect(useAuthStore.getState().faceVerifiedAt).toBeNull()

    await advance(FACE_SCAN_SUCCESS_DELAY_MS)

    expect(useAuthStore.getState().faceVerifiedAt).not.toBeNull()
    expect(useAuthStore.getState().faceVerificationMethod).toBe('face')
    expect(screen.getByText('Nội dung ứng dụng')).toBeInTheDocument()
  })

  describe('Quy tắc chấm công thủ công', () => {
    it('chặn quyền camera: KHÔNG hiện nút chấm công thủ công, chỉ cho thử lại', async () => {
      getUserMedia.mockRejectedValueOnce(
        Object.assign(new Error('denied'), { name: 'NotAllowedError' }),
      )
      renderGate()
      await openCamera()

      expect(screen.getByRole('alert')).toHaveTextContent(/chặn quyền truy cập camera/)
      expect(screen.queryByRole('button', { name: /Xác nhận chấm công/ })).toBeNull()
      expect(screen.queryByText('Nội dung ứng dụng')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: /Thử mở lại camera/ }))
      await openCamera()

      expect(getUserMedia).toHaveBeenCalledTimes(2)
      expect(screen.getByRole('button', { name: /Bắt đầu quét/ })).toBeInTheDocument()
    })

    it('không có camera và chưa từng cấp quyền: KHÔNG cho chấm công thủ công', async () => {
      getUserMedia.mockRejectedValueOnce(
        Object.assign(new Error('nf'), { name: 'NotFoundError' }),
      )
      renderGate()
      await openCamera()

      expect(screen.getByRole('alert')).toHaveTextContent(/Không tìm thấy camera/)
      expect(screen.queryByRole('button', { name: /Xác nhận chấm công/ })).toBeNull()
    })

    it('đã cấp quyền nhưng không thấy thiết bị (cam hỏng): cho chấm công thủ công', async () => {
      queryPermission.mockResolvedValue({ state: 'granted' })
      getUserMedia.mockRejectedValueOnce(
        Object.assign(new Error('nf'), { name: 'NotFoundError' }),
      )
      renderGate()
      await openCamera()

      expect(screen.getByRole('alert')).toHaveTextContent(/đã được cấp quyền/)
      expect(screen.getByRole('button', { name: /Xác nhận chấm công/ })).toBeInTheDocument()
    })

    it('camera không đọc được (NotReadableError): cho chấm công thủ công', async () => {
      getUserMedia.mockRejectedValueOnce(
        Object.assign(new Error('busy'), { name: 'NotReadableError' }),
      )
      renderGate()
      await openCamera()

      expect(screen.getByRole('button', { name: /Xác nhận chấm công/ })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Thử mở lại camera/ })).toBeInTheDocument()
    })

    it('đã cấp quyền nhưng không lên hình: cho chấm công thủ công, bấm là vào được app', async () => {
      mockVideoFrames(false)
      renderGate()
      await advance(CAMERA_FRAME_TIMEOUT_MS + 300)

      expect(screen.getByRole('alert')).toHaveTextContent(/không hiển thị hình ảnh/)
      expect(screen.queryByRole('button', { name: /Bắt đầu quét/ })).toBeNull()
      expect(stopTrack).toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: /Xác nhận chấm công/ }))
      await advance(1000)

      expect(screen.getByText(/Đã ghi nhận chấm công thủ công/)).toBeInTheDocument()
      await advance(FACE_SCAN_SUCCESS_DELAY_MS)

      expect(useAuthStore.getState().faceVerificationMethod).toBe('manual')
      expect(screen.getByText('Nội dung ứng dụng')).toBeInTheDocument()
    })

    it('camera chỉ trả về khung hình đen: cho chấm công thủ công', async () => {
      mockFramePixels(0)
      renderGate()
      await openCamera()

      expect(screen.getByRole('alert')).toHaveTextContent(/màn hình đen/)
      expect(screen.getByRole('button', { name: /Xác nhận chấm công/ })).toBeInTheDocument()
    })

    it('phòng tối nhưng vẫn có hình: KHÔNG bị coi là camera hỏng', async () => {
      mockFramePixels(30)
      renderGate()
      await openCamera()

      expect(screen.getByRole('button', { name: /Bắt đầu quét/ })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Xác nhận chấm công/ })).toBeNull()
    })

    it('camera bị rút giữa lúc quét: dừng quét và cho chấm công thủ công', async () => {
      const { stream, track } = createFakeStream()
      getUserMedia.mockResolvedValueOnce(stream)
      renderGate()
      await openCamera()

      fireEvent.click(screen.getByRole('button', { name: /Bắt đầu quét/ }))
      await advance(500)
      act(() => {
        track.readyState = 'ended'
        track.fire('ended')
      })

      expect(screen.getByRole('alert')).toHaveTextContent(/Mất kết nối camera/)
      expect(screen.getByRole('button', { name: /Xác nhận chấm công/ })).toBeInTheDocument()
      expect(useAuthStore.getState().faceVerifiedAt).toBeNull()
    })
  })

  it('đăng nhập lại hoặc đăng xuất: xóa trạng thái đã quét', () => {
    useAuthStore.getState().markFaceVerified('manual')
    useAuthStore.getState().login('new-token', {
      id: 7,
      name: 'Nguyễn Văn A',
      username: 'nva',
      role: 'Telesale',
    })
    expect(useAuthStore.getState().faceVerifiedAt).toBeNull()
    expect(useAuthStore.getState().faceVerificationMethod).toBeNull()

    useAuthStore.getState().markFaceVerified()
    expect(useAuthStore.getState().faceVerificationMethod).toBe('face')

    useAuthStore.getState().logout()
    expect(useAuthStore.getState().faceVerifiedAt).toBeNull()
  })
})
