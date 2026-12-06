// 收货地址簿服务（v3.3.0）：列表 / 新增 / 编辑 / 删除 / 设默认。
// 后端统一校验归属与上限；省市区允许为空，详细地址必填。
import { request } from './request'
import { API } from './config'

/** 收货地址 */
export interface UserAddress {
  id: string
  receiverName: string
  phone: string
  province?: string | null
  city?: string | null
  district?: string | null
  detail: string
  fullAddress: string
  isDefault: boolean
}

/** 新增/编辑请求体 */
export interface AddressInput {
  receiverName: string
  phone: string
  province?: string | null
  city?: string | null
  district?: string | null
  detail: string
  isDefault: boolean
}

/** 我的地址列表（默认置顶） */
export function listAddresses() {
  return request<UserAddress[]>(API.ADDRESSES)
}

/** 新增地址 */
export function createAddress(body: AddressInput) {
  return request<{ id: string }>(API.ADDRESSES, { method: 'POST', data: body })
}

/** 编辑地址 */
export function updateAddress(id: string, body: AddressInput) {
  return request<{ id: string }>(API.ADDRESS(id), { method: 'PUT', data: body })
}

/** 删除地址 */
export function removeAddress(id: string) {
  return request<{ success: boolean }>(API.ADDRESS(id), { method: 'DELETE' })
}

/** 设为默认 */
export function setDefaultAddress(id: string) {
  return request<{ success: boolean }>(API.ADDRESS_DEFAULT(id), { method: 'PUT', data: {} })
}