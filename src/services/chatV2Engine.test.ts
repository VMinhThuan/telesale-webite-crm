import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatV2Service } from './chatV2.service'
import { MemoryChatStorage } from './chatV2.storage'
import { ChatV2Engine, selectTotalUnread, selectUnreadByConv } from './chatV2Engine'
import { directConvId } from '../types/chatV2'

const A = 'locnuoc365_1'
const B = 'locnuoc365_2'
const C = 'locnuoc365_3'

function makeEngine(storage: MemoryChatStorage, me: string, name: string) {
  return new ChatV2Engine({
    service: new ChatV2Service('locnuoc365', storage),
    erp: 'locnuoc365',
    me,
    meName: name,
    cache: null,
    intervals: { active: 10, background: 10, hidden: 10 },
  })
}

describe('Chat V2 engine', () => {
  let storage: MemoryChatStorage
  let a: ChatV2Engine
  let b: ChatV2Engine
  let c: ChatV2Engine

  beforeEach(async () => {
    storage = new MemoryChatStorage()
    a = makeEngine(storage, A, 'An')
    b = makeEngine(storage, B, 'Bình')
    c = makeEngine(storage, C, 'Chi')
    // khởi tạo không bật vòng lặp: gọi poll thủ công
    await Promise.all([a, b, c].map((e) => e.poll(true)))
  })
  afterEach(() => [a, b, c].forEach((e) => e.stop()))

  it('gửi tin 1-1: người nhận nhận được qua chuông cửa + hộp thư, có toast và số chưa đọc', async () => {
    const convId = a.openDirect(B, 'Bình')
    expect(convId).toBe(directConvId(A, B))
    await a.sendText(convId, 'Chào Bình')

    await b.poll(false)
    const list = b.state.messages[convId]
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ from: A, fromName: 'An', text: 'Chào Bình', kind: 'text' })
    expect(b.getConversation(convId)?.memberIds.sort()).toEqual([A, B].sort())
    expect(selectTotalUnread(b.state, B)).toBe(1)
    expect(b.state.toasts).toHaveLength(1)
    expect(b.state.toasts[0]).toMatchObject({ title: 'An', body: 'Chào Bình', convId })

    // Người gửi không tự có chưa đọc/toast
    expect(selectTotalUnread(a.state, A)).toBe(0)
    expect(a.state.toasts).toHaveLength(0)
  })

  it('trả lời qua lại, thứ tự đúng và không trùng khi poll nhiều lần', async () => {
    const convId = a.openDirect(B, 'Bình')
    await a.sendText(convId, 'một')
    await b.poll(false)
    await new Promise((r) => setTimeout(r, 3)) // hai người khác nhau: tách mili giây
    await b.sendText(convId, 'hai')
    await a.poll(false)
    await a.poll(true)
    await b.poll(true)
    expect(a.state.messages[convId].map((m) => m.text)).toEqual(['một', 'hai'])
    expect(b.state.messages[convId].map((m) => m.text)).toEqual(['một', 'hai'])
  })

  it('mã hóa số điện thoại thành *** trước khi lưu lên R2', async () => {
    const convId = a.openDirect(B, 'Bình')
    await a.sendText(convId, 'gọi 0912 345 678 hoặc +84-912-345-678 nhé, đơn 12345')
    const stored = Array.from(storage.data.entries()).filter(([k]) => k.includes('/msgs/'))
    expect(stored).toHaveLength(1)
    expect((stored[0][1] as any).text).toBe('gọi *** hoặc *** nhé, đơn 12345')
    await b.poll(false)
    expect(b.state.messages[convId][0].text).toBe('gọi *** hoặc *** nhé, đơn 12345')
    // Không có chỗ nào trên R2 còn số thật
    expect(JSON.stringify(Array.from(storage.data.values()))).not.toMatch(/912\s?345\s?678/)
  })

  it('đánh dấu đã đọc khi mở hội thoại, và đồng bộ lên state R2', async () => {
    const convId = a.openDirect(B, 'Bình')
    await a.sendText(convId, 'xin chào')
    await b.poll(false)
    expect(selectUnreadByConv(b.state, B)[convId]).toBe(1)
    await b.openConversation(convId)
    expect(selectTotalUnread(b.state, B)).toBe(0)
    await b.flushState()
    const saved = await new ChatV2Service('locnuoc365', storage).getState(B)
    expect(saved.readAt[convId]).toBeTruthy()
    expect(saved.conversations.map((x) => x.id)).toContain(convId)
  })

  it('không báo toast khi đang xem đúng hội thoại', async () => {
    const convId = a.openDirect(B, 'Bình')
    await a.sendText(convId, 'tin 1')
    await b.poll(false)
    b.dismissToast(b.state.toasts[0].id)
    await b.openConversation(convId)
    b.setViewing(true)
    await a.sendText(convId, 'tin 2')
    await b.poll(false)
    expect(b.state.toasts).toHaveLength(0)
    expect(selectTotalUnread(b.state, B)).toBe(0)
  })

  it('gửi lỗi: đánh dấu failed rồi thử lại thành công', async () => {
    const convId = a.openDirect(B, 'Bình')
    storage.failNextPut = true
    await a.sendText(convId, 'tin lỗi')
    expect(a.state.messages[convId][0].status).toBe('failed')
    await a.retry(convId, a.state.messages[convId][0].id)
    expect(a.state.messages[convId][0].status).toBeUndefined()
    await b.poll(false)
    expect(b.state.messages[convId]).toHaveLength(1)
  })

  it('máy mới tải được lịch sử từ R2 (mới nhất trước, phân trang)', async () => {
    const convId = a.openDirect(B, 'Bình')
    for (let i = 1; i <= 5; i++) {
      await a.sendText(convId, `tin ${i}`)
      await new Promise((r) => setTimeout(r, 2)) // khác mili giây
    }
    const fresh = makeEngine(storage, A, 'An')
    fresh.openDirect(B, 'Bình')
    await fresh.loadHistory(convId, true)
    expect(fresh.state.messages[convId].map((m) => m.text)).toEqual(['tin 1', 'tin 2', 'tin 3', 'tin 4', 'tin 5'])
    fresh.stop()
  })

  describe('kết bạn', () => {
    it('gửi lời mời → chấp nhận → hai bên là bạn bè', async () => {
      await a.sendFriendRequest(B, 'Bình')
      expect(a.state.user.outgoing).toEqual([B])
      await b.poll(false)
      expect(b.state.user.incoming).toEqual([A])
      expect(b.state.toasts[0].body).toMatch(/lời mời kết bạn/)

      await b.acceptFriend(A, 'An')
      expect(b.state.user.friends).toEqual([A])
      await a.poll(false)
      expect(a.state.user.friends).toEqual([B])
      expect(a.state.user.outgoing).toEqual([])
    })

    it('hai người cùng gửi lời mời → tự thành bạn bè', async () => {
      await a.sendFriendRequest(B, 'Bình')
      await b.sendFriendRequest(A, 'An')
      await a.poll(false)
      await b.poll(false)
      expect(a.state.user.friends).toContain(B)
      expect(b.state.user.friends).toContain(A)
    })

    it('từ chối lời mời', async () => {
      await a.sendFriendRequest(B, 'Bình')
      await b.poll(false)
      b.declineFriend(A)
      expect(b.state.user.incoming).toEqual([])
      expect(b.state.user.friends).toEqual([])
    })
  })

  describe('nhóm: chỉ người đã kết bạn VÀ đã nhắn tin', () => {
    async function befriend(x: ChatV2Engine, xUid: string, y: ChatV2Engine, yUid: string) {
      await x.sendFriendRequest(yUid, 'y')
      await y.poll(false)
      await y.acceptFriend(xUid, 'x')
      await x.poll(false)
    }

    it('từ chối khi mới kết bạn mà chưa nhắn tin, hoặc nhắn tin mà chưa kết bạn', async () => {
      // A–B: bạn bè nhưng chưa nhắn
      await befriend(a, A, b, B)
      expect(a.getGroupEligibleUids()).toEqual([])
      expect((await a.createGroup('Nhóm X', [B])).error).toMatch(/đã kết bạn và đã nhắn tin/)

      // A–C: đã nhắn nhưng chưa kết bạn
      await a.sendText(a.openDirect(C, 'Chi'), 'hi')
      expect(a.getGroupEligibleUids()).toEqual([])
      expect((await a.createGroup('Nhóm X', [C])).error).toMatch(/đã kết bạn và đã nhắn tin/)
    })

    it('tạo được nhóm khi đủ điều kiện; thành viên nhận nhóm và nhắn trong nhóm', async () => {
      await befriend(a, A, b, B)
      await befriend(a, A, c, C)
      await a.sendText(a.openDirect(B, 'Bình'), 'chào B')
      await a.sendText(a.openDirect(C, 'Chi'), 'chào C')
      expect(a.getGroupEligibleUids().sort()).toEqual([B, C])

      expect((await a.createGroup('  ', [B, C])).error).toMatch(/tên nhóm/)
      expect((await a.createGroup('Nhóm X', [])).error).toMatch(/ít nhất 1 thành viên/)

      const res = await a.createGroup('Nhóm Bán Hàng', [B, C])
      expect(res.error).toBeUndefined()
      const groupId = res.convId!

      await b.poll(false)
      await c.poll(false)
      expect(b.getConversation(groupId)).toMatchObject({ type: 'group', name: 'Nhóm Bán Hàng', createdBy: A })
      expect(b.getConversation(groupId)?.memberIds.sort()).toEqual([A, B, C].sort())

      await b.sendText(groupId, 'Chào cả nhóm 0988 777 666')
      await a.poll(false)
      await c.poll(false)
      expect(a.state.messages[groupId][0].text).toBe('Chào cả nhóm ***')
      expect(c.state.messages[groupId][0].fromName).toBe('Bình')
      expect(c.state.toasts.at(-1)?.title).toBe('Bình · Nhóm Bán Hàng')
    })

    it('người nhận tin nhóm mà chưa biết nhóm vẫn dựng được hội thoại từ sự kiện', async () => {
      await befriend(a, A, b, B)
      await a.sendText(a.openDirect(B, 'Bình'), 'x')
      const { convId } = await a.createGroup('Nhóm Y', [B])
      const fresh = makeEngine(storage, B, 'Bình')
      await fresh.poll(true)
      expect(fresh.getConversation(convId!)?.name).toBe('Nhóm Y')
      fresh.stop()
    })
  })

  describe('thêm / xóa thành viên nhóm', () => {
    const D = 'locnuoc365_4'
    async function setupGroup() {
      const friend = async (x: ChatV2Engine, xUid: string, y: ChatV2Engine, yUid: string) => {
        await x.sendFriendRequest(yUid, 'y')
        await y.poll(false)
        await y.acceptFriend(xUid, 'x')
        await x.poll(false)
      }
      await friend(a, A, b, B)
      await friend(a, A, c, C)
      await a.sendText(a.openDirect(B, 'Bình'), 'b')
      await a.sendText(a.openDirect(C, 'Chi'), 'c')
      const { convId } = await a.createGroup('Nhóm Z', [B])
      await b.poll(false)
      return convId!
    }

    it('người tạo thêm thành viên (chỉ bạn bè đã nhắn tin); người mới nhận nhóm + toast, thành viên cũ cập nhật', async () => {
      const gid = await setupGroup()
      expect(a.getAddableUids(a.getConversation(gid)!, [B, C, D])).toEqual([C])
      expect((await a.addGroupMembers(gid, [D], [B, C, D])).error).toMatch(/đã kết bạn và đã nhắn tin/)

      expect((await a.addGroupMembers(gid, [C], [B, C, D], { [C]: 'Chi' })).error).toBeUndefined()
      expect(a.getConversation(gid)?.memberIds.sort()).toEqual([A, B, C].sort())

      await c.poll(false)
      expect(c.getConversation(gid)?.name).toBe('Nhóm Z')
      expect(c.state.toasts.at(-1)?.body).toBe('Bạn đã được thêm vào nhóm')
      await b.poll(false)
      expect(b.getConversation(gid)?.memberIds.sort()).toEqual([A, B, C].sort())

      // Tin nhóm giờ tới cả C
      await a.sendText(gid, 'chào mới')
      await c.poll(false)
      expect(c.state.messages[gid].at(-1)?.text).toBe('chào mới')
    })

    it('xóa thành viên: người bị xóa mất nhóm & tin đệm, không còn nhận tin; không xóa được người tạo', async () => {
      const gid = await setupGroup()
      await a.addGroupMembers(gid, [C], [B, C])
      await c.poll(false)
      await a.sendText(gid, 'trước khi xóa')
      await c.poll(false)
      await c.openConversation(gid)
      expect(c.state.messages[gid]).toHaveLength(1)

      expect((await a.removeGroupMember(gid, A)).error).toMatch(/người tạo/)
      expect((await a.removeGroupMember(gid, C)).error).toBeUndefined()
      expect(a.getConversation(gid)?.memberIds.sort()).toEqual([A, B].sort())

      await c.poll(false)
      expect(c.getConversation(gid)).toBeUndefined()
      expect(c.state.messages[gid]).toBeUndefined()
      expect(c.state.activeConvId).toBeNull()
      expect(c.state.toasts.at(-1)?.body).toBe('Bạn đã bị xóa khỏi nhóm')

      await a.sendText(gid, 'sau khi xóa')
      await c.poll(false)
      expect(c.state.messages[gid]).toBeUndefined()
      await b.poll(false)
      expect(b.getConversation(gid)?.memberIds.sort()).toEqual([A, B].sort())
    })

    it('nhóm chỉ còn 2 người thì không xóa nữa', async () => {
      const gid = await setupGroup() // A + B
      expect((await a.removeGroupMember(gid, B)).error).toMatch(/ít nhất 2 thành viên/)
    })

    it('thành viên thường không được thêm/xóa; admin thì được và thêm được bất kỳ ai trong danh bạ', async () => {
      const gid = await setupGroup()
      expect((await b.addGroupMembers(gid, [C], [A, C])).error).toMatch(/người tạo nhóm hoặc admin/)
      expect((await b.removeGroupMember(gid, A)).error).toMatch(/người tạo nhóm hoặc admin/)

      b.isAdmin = true
      // B không phải bạn của D nhưng là admin → được thêm
      expect(b.getAddableUids(b.getConversation(gid)!, [A, C, D]).sort()).toEqual([C, D].sort())
      expect((await b.addGroupMembers(gid, [D], [A, C, D], { [D]: 'Dũng' })).error).toBeUndefined()
      expect(a.getConversation(gid)?.memberIds).not.toContain(D)
      await a.poll(false)
      expect(a.getConversation(gid)?.memberIds).toContain(D)
      expect((await b.removeGroupMember(gid, D)).error).toBeUndefined()
    })
  })

  it('file đính kèm: kiểm tra giới hạn dung lượng', async () => {
    const convId = a.openDirect(B, 'Bình')
    const big = new File([new Uint8Array(11 * 1024 * 1024)], 'to.png', { type: 'image/png' })
    expect(await a.sendAttachment(convId, big)).toMatch(/Ảnh vượt quá 10 MB/)
    expect(a.state.messages[convId] || []).toHaveLength(0)
  })

  it('gửi ảnh/video/tệp: tải lên R2 và người nhận thấy đúng loại', async () => {
    const createUrl = vi.fn(() => 'blob:local')
    ;(globalThis as any).URL.createObjectURL = createUrl
    const convId = a.openDirect(B, 'Bình')
    expect(await a.sendAttachment(convId, new File(['x'], 'anh đẹp.png', { type: 'image/png' }))).toBeNull()
    expect(await a.sendAttachment(convId, new File(['x'], 'clip.mp4', { type: 'video/mp4' }))).toBeNull()
    expect(await a.sendAttachment(convId, new File(['x'], 'bao-gia.pdf', { type: 'application/pdf' }))).toBeNull()
    await b.poll(false)
    const got = b.state.messages[convId]
    expect(got.map((m) => m.kind)).toEqual(['image', 'video', 'file'])
    expect(got[0].file?.url).toMatch(/^https:\/\/files\.test\/chat-v2\/locnuoc365\/files\//)
    expect(got[0].file?.name).toBe('anh đẹp.png')
    expect(b.state.toasts.at(-1)?.body).toBe('📎 bao-gia.pdf')
  })
})
