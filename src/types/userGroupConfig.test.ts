import { describe, expect, it } from 'vitest'
import {
  addGroup,
  getLeaderGroups,
  getMemberGroup,
  getVisibleMemberIds,
  normalizeUserGroupsConfig,
  removeGroup,
  setUserGroups,
  updateGroup,
  UserGroup,
  validateGroupInput,
} from './userGroupConfig'

const NOW = '2026-12-17T03:00:00.000Z'

const seed = (): UserGroup[] => {
  let groups: UserGroup[] = []
  groups = addGroup(groups, { name: 'Nhóm A', leaderIds: ['10'], memberIds: ['1', '2'] }, 'locnuoc365', 'admin', 'gA', NOW)
  groups = addGroup(groups, { name: 'Nhóm B', leaderIds: ['11'], memberIds: ['3'] }, 'locnuoc365', 'admin', 'gB', NOW)
  groups = addGroup(groups, { name: 'Nhóm Z', leaderIds: ['10'], memberIds: ['1'] }, 'zomzem', 'admin', 'gZ', NOW)
  return groups
}

describe('validateGroupInput', () => {
  it('bắt buộc tên nhóm và ít nhất 1 trưởng nhóm', () => {
    expect(validateGroupInput({ name: '  ', leaderIds: ['1'] }, [], 'locnuoc365')).toMatch(/tên nhóm/)
    expect(validateGroupInput({ name: 'Nhóm 1', leaderIds: [] }, [], 'locnuoc365')).toMatch(/trưởng nhóm/)
    expect(validateGroupInput({ name: 'Nhóm 1', leaderIds: ['1'] }, [], 'locnuoc365')).toBeNull()
  })

  it('không cho trùng tên trong cùng ERP (không phân biệt hoa thường, khoảng trắng)', () => {
    const groups = seed()
    expect(validateGroupInput({ name: '  nhóm   a ', leaderIds: ['10'] }, groups, 'locnuoc365')).toMatch(/Đã có nhóm/)
    // Sửa chính nhóm đó thì không tính trùng
    expect(validateGroupInput({ name: 'Nhóm A', leaderIds: ['10'] }, groups, 'locnuoc365', 'gA')).toBeNull()
    // Khác ERP thì được trùng tên
    expect(validateGroupInput({ name: 'Nhóm A', leaderIds: ['10'] }, groups, 'zomzem')).toBeNull()
  })
})

describe('quy tắc: không vừa là trưởng nhóm vừa là thành viên của cùng 1 nhóm', () => {
  it('validateGroupInput từ chối khi trùng người giữa trưởng nhóm và thành viên', () => {
    expect(
      validateGroupInput({ name: 'Nhóm Mới', leaderIds: ['5', '6'], memberIds: ['7', '6'] }, [], 'locnuoc365'),
    ).toMatch(/không thể vừa là trưởng nhóm vừa là thành viên/)
    expect(
      validateGroupInput({ name: 'Nhóm Mới', leaderIds: ['5'], memberIds: ['7', '8'] }, [], 'locnuoc365'),
    ).toBeNull()
  })

  it('setUserGroups không cho gán thành viên vào nhóm mà người đó đang là trưởng nhóm (và ngược lại)', () => {
    const groups = seed() // '10' là trưởng nhóm gA; '1' là thành viên gA
    expect(() => setUserGroups(groups, '10', 'member', ['gA'], 'locnuoc365')).toThrow(/đang là trưởng nhóm của "Nhóm A"/)
    expect(() => setUserGroups(groups, '1', 'leader', ['gA'], 'locnuoc365')).toThrow(/đang là thành viên của "Nhóm A"/)
    // Nhóm khác thì được
    expect(() => setUserGroups(groups, '10', 'member', ['gB'], 'locnuoc365')).not.toThrow()
  })
})

describe('thêm / sửa / xóa nhóm', () => {
  it('mỗi nhân viên chỉ thuộc 1 nhóm: thêm vào nhóm mới sẽ gỡ khỏi nhóm cũ cùng ERP', () => {
    const groups = updateGroup(seed(), 'gB', { name: 'Nhóm B', leaderIds: ['11', '12'], memberIds: ['3', '1'] }, 'admin', NOW)
    expect(groups.find((g) => g.id === 'gA')!.memberIds).toEqual(['2'])
    expect(groups.find((g) => g.id === 'gB')!.memberIds).toEqual(['3', '1'])
    expect(groups.find((g) => g.id === 'gB')!.leaderIds).toEqual(['11', '12'])
    // Nhóm ở ERP khác không bị ảnh hưởng
    expect(groups.find((g) => g.id === 'gZ')!.memberIds).toEqual(['1'])
  })

  it('sửa nhóm đã bị xóa thì báo lỗi', () => {
    expect(() => updateGroup([], 'x', { name: 'X', leaderIds: ['1'] })).toThrow(/không còn tồn tại/)
  })

  it('xóa nhóm', () => {
    expect(removeGroup(seed(), 'gA').map((g) => g.id)).toEqual(['gB', 'gZ'])
  })
})

describe('setUserGroups (nút Chỉnh sửa người dùng)', () => {
  it('nhân viên: chuyển sang nhóm khác hoặc bỏ nhóm', () => {
    let groups = setUserGroups(seed(), '2', 'member', ['gB'], 'locnuoc365', 'admin', NOW)
    expect(getMemberGroup(groups, '2', 'locnuoc365')?.id).toBe('gB')
    expect(groups.find((g) => g.id === 'gA')!.memberIds).toEqual(['1'])

    groups = setUserGroups(groups, '2', 'member', [], 'locnuoc365')
    expect(getMemberGroup(groups, '2', 'locnuoc365')).toBeNull()
  })

  it('nhân viên chỉ giữ 1 nhóm dù truyền nhiều', () => {
    const groups = setUserGroups(seed(), '9', 'member', ['gA', 'gB'], 'locnuoc365')
    expect(groups.filter((g) => g.memberIds.includes('9')).map((g) => g.id)).toEqual(['gA'])
  })

  it('trưởng nhóm: phụ trách nhiều nhóm', () => {
    const groups = setUserGroups(seed(), '10', 'leader', ['gA', 'gB'], 'locnuoc365')
    expect(getLeaderGroups(groups, '10', 'locnuoc365').map((g) => g.id)).toEqual(['gA', 'gB'])
    // Nhóm ERP khác giữ nguyên
    expect(getLeaderGroups(groups, '10', 'zomzem').map((g) => g.id)).toEqual(['gZ'])
  })
})

describe('getVisibleMemberIds', () => {
  it('gộp thành viên của mọi nhóm trưởng nhóm phụ trách, theo đúng ERP', () => {
    const groups = setUserGroups(seed(), '10', 'leader', ['gA', 'gB'], 'locnuoc365')
    expect(getVisibleMemberIds(groups, '10', 'locnuoc365').sort()).toEqual(['1', '2', '3'])
    expect(getVisibleMemberIds(groups, '10', 'zomzem')).toEqual(['1'])
    expect(getVisibleMemberIds(groups, '999', 'locnuoc365')).toEqual([])
  })
})

describe('normalizeUserGroupsConfig', () => {
  it('bỏ bản ghi hỏng, ép id về chuỗi và loại trùng', () => {
    const config = normalizeUserGroupsConfig({
      groups: [
        { id: 'g1', name: ' Nhóm  1 ', leaderIds: [5, '5'], memberIds: [1, 2, 2] },
        { id: '', name: 'hỏng' },
        null,
      ],
    })
    expect(config.groups).toHaveLength(1)
    expect(config.groups[0]).toMatchObject({
      name: 'Nhóm 1',
      source_erp: 'locnuoc365',
      leaderIds: ['5'],
      memberIds: ['1', '2'],
    })
  })
})
