import { ErpSource } from './api'

export interface CustomBranchItem {
  id: string // UUID duy nhất của cấu hình
  campaign_id?: number // ID chiến dịch (nếu có, mặc định là branch_id)
  name?: string // Tên chiến dịch hiển thị trên dropdown (VD: "Bình Dương (Dĩ An)"). Fallback sang branch_name nếu trống
  branch_id: number // ID chi nhánh thực tế trên hệ thống ERP (VD: 104)
  branch_name: string // Tên chi nhánh hiển thị ở Cột 1 và Cột 3 (VD: "Dĩ An")
  source_erp: ErpSource // Nguồn hệ thống: 'locnuoc365' | 'zomzem'
  is_active: boolean // Trạng thái kích hoạt (true: hiển thị cho telesale, false: ẩn)
  updatedAt?: string
  updatedBy?: string
}

export interface CustomBranchConfigFile {
  version: string
  updatedAt: string
  updatedBy?: string
  branches: CustomBranchItem[]
  branchAddresses?: Record<string, string> // key: `${source_erp}_${branch_id}` -> địa chỉ chi nhánh
  /** Chi nhánh do ADMIN ghim cho từng ERP: `${source_erp}` -> `${source_erp}_${branch_id}`. Mọi người dùng vào Telesale đều thấy chi nhánh này đầu tiên */
  pinnedBranches?: Record<string, string>
  /** Thông tin chi nhánh đã ghim (theo ERP), để người dùng không có chi nhánh này trong chiến dịch của mình vẫn thấy */
  pinnedBranchInfo?: Record<string, PinnedBranchInfo>
}

export interface PinnedBranchInfo {
  key: string
  id: number
  name: string
  source_erp: ErpSource
}

export const defaultCustomBranchConfig: CustomBranchConfigFile = {
  version: '1.0',
  updatedAt: new Date().toISOString(),
  branches: [],
  branchAddresses: {},
  pinnedBranches: {},
  pinnedBranchInfo: {},
}
