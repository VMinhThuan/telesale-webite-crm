import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../store/useAuthStore'
import { ChatV2Service } from '../../services/chatV2.service'
import { MemoryChatStorage, setChatStorage } from '../../services/chatV2.storage'
import { ChatV2Engine } from '../../services/chatV2Engine'
import { getChatV2Engine, startChatV2, stopChatV2, useChatV2Badge } from '../../services/chatV2Runtime'
import { ChatV2Toasts } from '../../components/common/ChatV2Toasts'

const DIRECTORY = vi.hoisted(() => [
  { id: 1, first_name: 'Tôi Là An', phan_quyen: 'nv' },
  { id: 2, first_name: 'Nguyễn Văn Bình', phan_quyen: 'nv', chuc_vu: 'Nhân viên' },
  { id: 3, first_name: 'Trần Thị Chi', phan_quyen: 'nv' },
  { id: 4, first_name: 'Lê Văn Dũng', phan_quyen: 'nv' },
])

vi.mock('../../hooks/useAuth', () => {
  const result = { data: DIRECTORY, isLoading: false, refetch: () => undefined }
  return { useUserLists: () => result }
})
vi.mock('../../utils/notify', () => ({ notify: vi.fn() }))

import { ChatV2 } from './index'

const BadgeProbe = () => {
  const b = useChatV2Badge()
  return <span data-testid="badge">{b.total}</span>
}

function renderApp() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/chat-v2']}>
        <BadgeProbe />
        <ChatV2 />
        <ChatV2Toasts />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })

describe('Trang Chat V2', () => {
  let storage: MemoryChatStorage
  let bob: ChatV2Engine

  beforeEach(async () => {
    window.HTMLElement.prototype.scrollTo = vi.fn()
    Object.defineProperty(window, 'innerWidth', { value: 1400, configurable: true })
    storage = new MemoryChatStorage()
    setChatStorage(storage)
    localStorage.clear()
    useAuthStore.setState({
      activeErp: 'locnuoc365',
      isAuthenticated: true,
      user: { id: 1, name: 'Tôi Là An', username: 'an', role: 'nv' } as any,
    })
    startChatV2({ erp: 'locnuoc365', userId: 1, userName: 'Tôi Là An' })
    bob = new ChatV2Engine({
      service: new ChatV2Service('locnuoc365', storage),
      erp: 'locnuoc365',
      me: 'locnuoc365_2',
      meName: 'Nguyễn Văn Bình',
      cache: null,
    })
    await bob.poll(true)
  })

  afterEach(() => {
    stopChatV2()
    bob.stop()
    setChatStorage(null)
  })

  it('tìm người dùng (không dấu) → nhắn tin → số điện thoại hiển thị ***; người kia nhận được', async () => {
    renderApp()
    await flush()

    fireEvent.change(screen.getByLabelText('Tìm kiếm người dùng'), { target: { value: 'binh' } })
    expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument()
    expect(screen.queryByText('Trần Thị Chi')).toBeNull()
    fireEvent.click(screen.getByText('Nguyễn Văn Bình'))

    const input = screen.getByPlaceholderText(/Nhập tin nhắn/)
    fireEvent.change(input, { target: { value: 'Gọi em 0912 345 678 nhé 😀' } })
    expect(screen.getByText(/sẽ tự động được mã hóa thành \*\*\*/)).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter' })
    await flush()

    const msgs = screen.getAllByTestId('cv2-msg')
    expect(msgs).toHaveLength(1)
    expect(msgs[0]).toHaveTextContent('Gọi em *** nhé 😀')
    expect(msgs[0]).not.toHaveTextContent('0912')

    await bob.poll(false)
    expect(Object.values(bob.state.messages)[0][0].text).toBe('Gọi em *** nhé 😀')
  })

  it('tin mới từ người khác hiện lên khung chat (làm mới), có toast + nút đỏ khi chưa mở hội thoại', async () => {
    renderApp()
    await flush()
    expect(screen.getByTestId('badge')).toHaveTextContent('0')

    // Bình nhắn trước cho An (An chưa mở hội thoại nào)
    const convId = bob.openDirect('locnuoc365_1', 'Tôi Là An')
    await bob.sendText(convId, 'Chào An')
    await act(async () => { await getChatV2Engine()!.poll(false) })

    expect(screen.getByTestId('badge')).toHaveTextContent('1')
    const toast = screen.getByRole('region', { name: 'Thông báo tin nhắn mới' })
    expect(within(toast).getByText('Nguyễn Văn Bình')).toBeInTheDocument()
    expect(within(toast).getByText('Chào An')).toBeInTheDocument()

    // Bấm toast → mở hội thoại, hiện tin, nút đỏ về 0
    fireEvent.click(within(toast).getByText('Chào An'))
    await flush()
    expect(screen.getAllByTestId('cv2-msg')[0]).toHaveTextContent('Chào An')
    expect(screen.getByTestId('badge')).toHaveTextContent('0')

    // Bình nhắn tiếp: tin hiện ngay trong khung chat khi An đang xem, không có toast mới
    await bob.sendText(convId, 'An ơi')
    await act(async () => { await getChatV2Engine()!.poll(false) })
    await waitFor(() => expect(screen.getAllByTestId('cv2-msg')).toHaveLength(2))
    expect(screen.queryByRole('region', { name: 'Thông báo tin nhắn mới' })).toBeNull()
  })

  it('kết bạn: có nút Kết bạn → lời mời tới người kia và hiện nút đỏ', async () => {
    renderApp()
    await flush()
    fireEvent.change(screen.getByLabelText('Tìm kiếm người dùng'), { target: { value: 'chi' } })
    fireEvent.click(screen.getByText('Trần Thị Chi'))
    fireEvent.click(screen.getByRole('button', { name: /Kết bạn/ }))
    await flush()
    expect(screen.getByText(/Đã gửi lời mời/)).toBeInTheDocument()

    // Người nhận (Bình) nhận lời mời
    const bobFriend = new ChatV2Engine({
      service: new ChatV2Service('locnuoc365', storage),
      erp: 'locnuoc365', me: 'locnuoc365_3', meName: 'Trần Thị Chi', cache: null,
    })
    await bobFriend.poll(true)
    expect(bobFriend.state.user.incoming).toEqual(['locnuoc365_1'])
    bobFriend.stop()
  })

  it('tạo nhóm: bị chặn khi chưa kết bạn / chưa nhắn tin', async () => {
    renderApp()
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm chat' }))
    expect(screen.getByText(/Bạn chưa có bạn bè nào/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tạo nhóm' })).toBeDisabled()
  })

  it('gửi tệp qua nút đính kèm: tệp quá lớn bị từ chối, không tạo tin', async () => {
    renderApp()
    await flush()
    fireEvent.change(screen.getByLabelText('Tìm kiếm người dùng'), { target: { value: 'binh' } })
    fireEvent.click(screen.getByText('Nguyễn Văn Bình'))
    const big = new File([new Uint8Array(26 * 1024 * 1024)], 'lon.zip', { type: 'application/zip' })
    fireEvent.change(screen.getByTestId('cv2-file-input'), { target: { files: [big] } })
    await flush()
    expect(screen.queryAllByTestId('cv2-msg')).toHaveLength(0)
  })

  describe('panel thông tin hội thoại', () => {
    async function makeGroupWithBinh() {
      const me = getChatV2Engine()!
      // Kết bạn + nhắn tin với Bình rồi tạo nhóm
      await me.sendFriendRequest('locnuoc365_2', 'Nguyễn Văn Bình')
      await bob.poll(false)
      await bob.acceptFriend('locnuoc365_1', 'Tôi Là An')
      await me.poll(false)
      await me.sendText(me.openDirect('locnuoc365_2', 'Nguyễn Văn Bình'), 'xin chào')
      const res = await me.createGroup('Nhóm Test', ['locnuoc365_2'])
      return { me, gid: res.convId! }
    }

    it('chat 1-1: hiện tệp đã chia sẻ, không có mục thành viên', async () => {
      const me = getChatV2Engine()!
      const convId = me.openDirect('locnuoc365_2', 'Nguyễn Văn Bình')
      ;(globalThis as any).URL.createObjectURL = () => 'blob:x'
      await me.sendAttachment(convId, new File(['x'], 'bao-gia.pdf', { type: 'application/pdf' }))
      await me.sendAttachment(convId, new File(['x'], 'anh.png', { type: 'image/png' }))
      renderApp()
      await flush()
      const panel = screen.getByRole('complementary', { name: 'Thông tin hội thoại' })
      expect(within(panel).queryByLabelText('Thành viên nhóm')).toBeNull()
      expect(within(panel).getAllByTestId('cv2-shared-file')).toHaveLength(1)
      expect(within(panel).getByText('bao-gia.pdf')).toBeInTheDocument()
      expect(within(panel).getAllByTestId('cv2-shared-media')).toHaveLength(1)
    })

    it('nhóm: người tạo thấy thành viên, thêm và xóa được', async () => {
      const { me, gid } = await makeGroupWithBinh()
      // thêm D vào danh sách bạn bè + đã nhắn tin để đủ điều kiện
      const dun = new ChatV2Engine({
        service: new ChatV2Service('locnuoc365', storage),
        erp: 'locnuoc365', me: 'locnuoc365_4', meName: 'Lê Văn Dũng', cache: null,
      })
      await me.sendFriendRequest('locnuoc365_4', 'Lê Văn Dũng')
      await dun.poll(true)
      await dun.acceptFriend('locnuoc365_1', 'Tôi Là An')
      await me.poll(false)
      await me.sendText(me.openDirect('locnuoc365_4', 'Lê Văn Dũng'), 'chào Dũng')
      await me.openConversation(gid)

      renderApp()
      await flush()
      const panel = screen.getByRole('complementary', { name: 'Thông tin hội thoại' })
      const members = within(panel).getAllByTestId('cv2-member')
      expect(members).toHaveLength(2)
      expect(members[0]).toHaveTextContent('Tôi Là An (Bạn)')
      expect(members[0]).toHaveTextContent('Người tạo')
      expect(within(members[0]).queryByRole('button')).toBeNull() // không xóa được người tạo

      // Thêm
      fireEvent.click(within(panel).getByRole('button', { name: /Thêm/ }))
      const dialog = screen.getByRole('group', { name: 'Người có thể thêm' })
      fireEvent.click(within(dialog).getByText('Lê Văn Dũng'))
      fireEvent.click(screen.getByRole('button', { name: /^Thêm \(1\)/ }))
      await flush()
      expect(within(panel).getAllByTestId('cv2-member')).toHaveLength(3)

      // Xóa (xác nhận 2 bước)
      fireEvent.click(within(panel).getByRole('button', { name: 'Xóa Nguyễn Văn Bình khỏi nhóm' }))
      fireEvent.click(within(panel).getByRole('button', { name: 'Xác nhận xóa Nguyễn Văn Bình' }))
      await flush()
      expect(within(panel).getAllByTestId('cv2-member')).toHaveLength(2)
      expect(within(panel).queryByText('Nguyễn Văn Bình')).toBeNull()
      dun.stop()
    })

    it('thành viên thường: không có nút thêm/xóa, có ghi chú quyền', async () => {
      // Bình tạo nhóm, mời An
      await bob.sendFriendRequest('locnuoc365_1', 'Tôi Là An')
      const me = getChatV2Engine()!
      await me.poll(true)
      await me.acceptFriend('locnuoc365_2', 'Nguyễn Văn Bình')
      await bob.poll(false)
      await bob.sendText(bob.openDirect('locnuoc365_1', 'Tôi Là An'), 'hi')
      const { convId } = await bob.createGroup('Nhóm Của Bình', ['locnuoc365_1'])
      await me.poll(false)
      await me.openConversation(convId!)

      renderApp()
      await flush()
      const panel = screen.getByRole('complementary', { name: 'Thông tin hội thoại' })
      expect(within(panel).queryByRole('button', { name: /Thêm/ })).toBeNull()
      expect(within(panel).queryByRole('button', { name: /khỏi nhóm/ })).toBeNull()
      expect(within(panel).getByText(/Chỉ người tạo nhóm hoặc admin/)).toBeInTheDocument()
    })
  })
})
