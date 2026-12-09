import { beforeEach, describe, expect, it, vi } from 'vitest'
import { telesaleService } from './telesale.service'
import apiClient, { getActiveErp } from './apiClient'
import customBranchConfigService from './customBranchConfig.service'

vi.mock('./apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apiClient')>()
  return {
    ...actual,
    default: {
      post: vi.fn(),
      get: vi.fn(),
    },
    getActiveErp: vi.fn(() => 'locnuoc365'),
    getApiClient: vi.fn(() => ({
      post: vi.fn(),
      get: vi.fn(),
    })),
  }
})

vi.mock('./customBranchConfig.service', () => ({
  default: {
    getConfig: vi.fn(),
  },
}))

describe('telesaleService.getCampaigns', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getActiveErp).mockReturnValue('locnuoc365')
  })

  it('lấy chiến dịch từ hệ thống ERP đang đăng nhập và chỉ gộp chi nhánh bổ sung active của đúng hệ thống đó', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      result: {
        items: [
          { campaign_id: 1, name: 'Hà Nội', branch_id: 3, branch_name: 'Chi Nhánh Đại Kim' },
        ],
      },
    })
    vi.mocked(customBranchConfigService.getConfig).mockResolvedValueOnce({
      version: '1.0',
      updatedAt: '2026-11-20T00:00:00Z',
      branches: [
        {
          id: 'b-104',
          name: 'Lào Xao',
          branch_id: 104,
          branch_name: 'An Phước',
          source_erp: 'locnuoc365',
          is_active: true,
        },
        {
          id: 'b-zz',
          name: 'Dĩ An Zomzem',
          branch_id: 205,
          branch_name: 'Chi Nhánh Dĩ An',
          source_erp: 'zomzem',
          is_active: true,
        },
        {
          id: 'b-999',
          name: 'Tạm ẩn',
          branch_id: 999,
          branch_name: 'Chi Nhánh Ẩn',
          source_erp: 'locnuoc365',
          is_active: false,
        },
      ],
    })

    const res = await telesaleService.getCampaigns()

    expect(res.items).toHaveLength(2)
    expect(res.items[0]).toEqual({
      campaign_id: 1,
      name: 'Hà Nội',
      branch_id: 3,
      branch_name: 'Chi Nhánh Đại Kim',
      source_erp: 'locnuoc365',
      is_custom: false,
    })
    expect(res.items[1]).toEqual({
      campaign_id: 104,
      name: 'Lào Xao',
      branch_id: 104,
      branch_name: 'An Phước',
      source_erp: 'locnuoc365',
      is_custom: true,
    })
  })

  it('khi đăng nhập Zomzem chỉ lấy chiến dịch Zomzem và chi nhánh bổ sung của Zomzem', async () => {
    vi.mocked(getActiveErp).mockReturnValue('zomzem')
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      result: {
        items: [
          { campaign_id: 122, name: 'TP. Hồ Chí Minh', branch_id: 3, branch_name: 'Gò Vấp' },
        ],
      },
    })
    vi.mocked(customBranchConfigService.getConfig).mockResolvedValueOnce({
      version: '1.0',
      updatedAt: '2026-11-20T00:00:00Z',
      branches: [
        {
          id: 'b-104',
          name: 'Lào Xao',
          branch_id: 104,
          branch_name: 'An Phước',
          source_erp: 'locnuoc365',
          is_active: true,
        },
        {
          id: 'b-zz',
          name: 'Bình Dương (Dĩ An)',
          branch_id: 205,
          branch_name: 'Dĩ An',
          source_erp: 'zomzem',
          is_active: true,
        },
      ],
    })

    const res = await telesaleService.getCampaigns()

    expect(res.items).toHaveLength(2)
    expect(res.items[0].source_erp).toBe('zomzem')
    expect(res.items[0].branch_name).toBe('Gò Vấp')
    expect(res.items[1].source_erp).toBe('zomzem')
    expect(res.items[1].branch_name).toBe('Dĩ An')
  })

  it('không thêm trùng chi nhánh nếu branch_id đã tồn tại trong API campaigns', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      result: {
        items: [
          { campaign_id: 1, name: 'Hà Nội', branch_id: 3, branch_name: 'Chi Nhánh Đại Kim' },
        ],
      },
    })
    vi.mocked(customBranchConfigService.getConfig).mockResolvedValueOnce({
      version: '1.0',
      updatedAt: '2026-11-20T00:00:00Z',
      branches: [
        {
          id: 'b-dup',
          name: 'Đại Kim duplicate',
          branch_id: 3,
          branch_name: 'Chi Nhánh Đại Kim',
          source_erp: 'locnuoc365',
          is_active: true,
        },
      ],
    })

    const res = await telesaleService.getCampaigns()
    expect(res.items).toHaveLength(1)
    expect(res.items[0].branch_id).toBe(3)
    expect(res.items[0].is_custom).toBe(false)
  })
})

describe('telesaleService.getNextCustomer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('bắt buộc ném AppApiError khi BE trả về success: false kèm thông báo lỗi (kể cả HTTP 200)', async () => {
    const { getApiClient } = await import('./apiClient')
    const mockPost = vi.fn().mockResolvedValue({
      result: null,
      success: false,
      error: 'Không có khách hàng nào để gọi',
    })
    ;(getApiClient as any).mockReturnValue({ post: mockPost })

    await expect(
      telesaleService.getNextCustomer({ campaign_id: 724, call_mode: 'chien_dich' }, 'locnuoc365'),
    ).rejects.toThrow('Không có khách hàng nào để gọi')
  })

  it('bắt buộc ném AppApiError khi BE trả về result: null', async () => {
    const { getApiClient } = await import('./apiClient')
    const mockPost = vi.fn().mockResolvedValue({
      result: null,
      success: true,
      error: null,
    })
    ;(getApiClient as any).mockReturnValue({ post: mockPost })

    await expect(
      telesaleService.getNextCustomer({ campaign_id: 724, call_mode: 'chien_dich' }, 'locnuoc365'),
    ).rejects.toThrow('Không có khách hàng nào để gọi')
  })

  it('trả về dữ liệu khách hàng hợp lệ kèm source_erp khi BE phản hồi thành công', async () => {
    const { getApiClient } = await import('./apiClient')
    const mockCustomer = {
      customer_id: 999,
      customer_name: 'Nguyễn Văn Test',
      phone_masked: '098*****88',
      members: [],
    }
    const mockPost = vi.fn().mockResolvedValue({
      result: mockCustomer,
      success: true,
      error: null,
    })
    ;(getApiClient as any).mockReturnValue({ post: mockPost })

    const res = await telesaleService.getNextCustomer(
      { campaign_id: 724, call_mode: 'chien_dich' },
      'locnuoc365',
    )

    expect(res).toBeDefined()
    expect(res.customer_id).toBe(999)
    expect(res.customer_name).toBe('Nguyễn Văn Test')
    expect(res.source_erp).toBe('locnuoc365')
  })
})
