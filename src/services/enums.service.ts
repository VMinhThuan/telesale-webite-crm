import { API_ENDPOINTS } from '../constants/apiEndpoints'
import { EnumsCatalog } from '../types/api'
import apiClient from './apiClient'

// Cấu trúc danh mục mặc định ban đầu tránh lỗi null/undefined
const emptyEnumsCatalog: EnumsCatalog = {
  order_status: [],
  call_result: [],
  care_result: [],
  customer_status: [],
  services: [],
  do_can_mang: [],
  machine_problem: [],
  denied_reason: [],
  phong_ban: [],
  bo_phan: [],
  huy_note: [],
  tra_ve_note: [],
  relationship: [],
}

export const enumsService = {
  /**
   * Lấy danh mục mã và trạng thái từ máy chủ ERP đang đăng nhập
   */
  async getEnums(types?: string[]): Promise<EnumsCatalog> {
    const queryParam = types && types.length > 0 ? `?types=${types.join(',')}` : ''
    try {
      const response = await apiClient.get<any, { result: EnumsCatalog }>(
        `${API_ENDPOINTS.ENUMS}${queryParam}`,
      )
      const data = response?.result || response
      if (!data || typeof data !== 'object') {
        return emptyEnumsCatalog
      }
      return {
        ...emptyEnumsCatalog,
        ...data,
      }
    } catch (err) {
      console.warn('[Enums] Lỗi lấy danh mục hệ thống:', err)
      return emptyEnumsCatalog
    }
  },
}

export default enumsService
