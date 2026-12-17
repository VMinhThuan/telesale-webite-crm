/**
 * Chọn chi nhánh hiển thị cho lịch hẹn Telesale theo thứ tự ưu tiên:
 *  1. Chi nhánh người dùng đã chủ động chọn cho tab này (draft)
 *  2. Chi nhánh người dùng đã GHIM (nếu còn trong danh sách chi nhánh khả dụng)
 *  3. Chi nhánh gốc của chiến dịch
 */
export function resolveActiveBranchKey(args: {
  draftBranchKey?: string
  draftBranchId?: number
  draftBranchSourceErp?: string
  campaignSourceErp: string
  campaignBranchKey: string
  pinnedBranchKey?: string
  availableKeys: string[]
}): string {
  if (args.draftBranchKey) return args.draftBranchKey
  if (args.draftBranchId) {
    return `${args.draftBranchSourceErp || args.campaignSourceErp}_${args.draftBranchId}`
  }
  if (args.pinnedBranchKey && args.availableKeys.includes(args.pinnedBranchKey)) {
    return args.pinnedBranchKey
  }
  return args.campaignBranchKey
}

export interface BranchLike {
  key: string
  id: number
  name: string
  source_erp: string
}

/**
 * Thêm chi nhánh admin đã ghim vào danh sách chi nhánh của người dùng nếu chưa có
 * (sale chỉ thấy chi nhánh thuộc chiến dịch của mình, nhưng chi nhánh ghim phải hiện với mọi sale).
 */
export function withPinnedBranch<T extends BranchLike>(
  branches: T[],
  pinnedInfo: BranchLike | undefined,
  activeErp: string,
): Array<T | BranchLike> {
  if (!pinnedInfo || pinnedInfo.source_erp !== activeErp) return branches
  if (branches.some((b) => b.key === pinnedInfo.key)) return branches
  return [...branches, { key: pinnedInfo.key, id: pinnedInfo.id, name: pinnedInfo.name, source_erp: pinnedInfo.source_erp }]
}
