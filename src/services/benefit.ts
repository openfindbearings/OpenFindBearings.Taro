// 我的权益服务（v3.1.0）：已购权益卡列表（置顶卡等），走 BFF /mobile/me/benefits。
// 状态：1=生效中 / 3=已过期（服务端按 EndAt 惰性判定），闭源囤积后新增 0=未使用。
import { request } from './request'
import { API, buildQuery } from './config'
import type { Paged } from './bearing'

/** 已购权益卡条目 */
export interface MyBenefit {
  id: string
  productId: string
  name: string
  benefitType: string
  targetRef?: string | null
  startAt?: string | null
  endAt?: string | null
  status: number
  remainingCount?: number | null
}

/** 拉取我的权益（1=生效中 / 3=已过期，不传=全部） */
export function getMyBenefits(params: { status?: number; page?: number; pageSize?: number } = {}) {
  const qs = buildQuery({
    status: params.status,
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20
  })
  return request<Paged<MyBenefit>>(`${API.MY_BENEFITS}?${qs}`)
}

/** 我的页角标汇总（v3.2.1）：生效中权益数 + 待发货订单数 */
export interface MySummary {
  benefitCount: number
  pendingShipCount: number
}

/** 拉取我的页角标汇总（登录态） */
export function getMySummary() {
  return request<MySummary>(API.MY_SUMMARY)
}

/** 计算剩余天数（向上取整；已过期返回 0） */
export function remainDays(endAt?: string | null): number {
  if (!endAt) return 0
  const end = new Date(endAt).getTime()
  const diff = end - Date.now()
  if (diff <= 0) return 0
  return Math.ceil(diff / 86400000)
}