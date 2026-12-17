import { describe, expect, it } from 'vitest'
import { resolveActiveBranchKey, withPinnedBranch } from './pinnedBranch'

const base = {
  campaignSourceErp: 'locnuoc365',
  campaignBranchKey: 'locnuoc365_3',
  availableKeys: ['locnuoc365_3', 'locnuoc365_6', 'locnuoc365_9'],
}

describe('resolveActiveBranchKey', () => {
  it('chưa ghim, chưa chọn → chi nhánh gốc của chiến dịch', () => {
    expect(resolveActiveBranchKey({ ...base })).toBe('locnuoc365_3')
  })
  it('đã ghim → hiển thị chi nhánh ghim đầu tiên khi vào Telesale', () => {
    expect(resolveActiveBranchKey({ ...base, pinnedBranchKey: 'locnuoc365_6' })).toBe('locnuoc365_6')
  })
  it('người dùng chủ động chọn chi nhánh khác cho tab thì ưu tiên lựa chọn đó', () => {
    expect(resolveActiveBranchKey({ ...base, pinnedBranchKey: 'locnuoc365_6', draftBranchKey: 'locnuoc365_9' })).toBe('locnuoc365_9')
    expect(resolveActiveBranchKey({ ...base, pinnedBranchKey: 'locnuoc365_6', draftBranchId: 9 })).toBe('locnuoc365_9')
  })
  it('chi nhánh ghim không còn trong danh sách khả dụng → quay về chi nhánh gốc', () => {
    expect(resolveActiveBranchKey({ ...base, pinnedBranchKey: 'locnuoc365_77' })).toBe('locnuoc365_3')
  })
})


describe('withPinnedBranch: chi nhánh ghim hiện với mọi sale', () => {
  const mine = [{ key: 'locnuoc365_3', id: 3, name: 'Đại Kim', source_erp: 'locnuoc365' }]
  const info = { key: 'locnuoc365_6', id: 6, name: 'Bắc Giang', source_erp: 'locnuoc365' }

  it('sale không có chi nhánh ghim trong chiến dịch → vẫn được thêm vào danh sách và chọn làm mặc định', () => {
    const list = withPinnedBranch(mine, info, 'locnuoc365')
    expect(list.map((b) => b.key)).toEqual(['locnuoc365_3', 'locnuoc365_6'])
    expect(
      resolveActiveBranchKey({
        campaignSourceErp: 'locnuoc365',
        campaignBranchKey: 'locnuoc365_3',
        pinnedBranchKey: 'locnuoc365_6',
        availableKeys: list.map((b) => b.key),
      }),
    ).toBe('locnuoc365_6')
  })
  it('không thêm trùng, không thêm khi khác ERP hoặc chưa ghim', () => {
    expect(withPinnedBranch([...mine, info], info, 'locnuoc365')).toHaveLength(2)
    expect(withPinnedBranch(mine, { ...info, source_erp: 'zomzem' }, 'locnuoc365')).toEqual(mine)
    expect(withPinnedBranch(mine, undefined, 'locnuoc365')).toEqual(mine)
  })
})
