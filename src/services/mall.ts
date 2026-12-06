// 商城服务（v2.3.0 商城虚拟权益）：目录 / 积分兑换 / 我的订单，走 BFF /mobile/mall/*
// 一期实装置顶卡：兑换须带 targetRef=MerchantBearingId（商品管理页"置顶"入口）
// 改动说明（v2.14.0 商城导购）：新增货源流 getMallFeed——商城 Tab 商品瀑布流数据源
import { request } from './request'
import { API, buildQuery } from './config'
import { DEFAULT_PAGE_SIZE } from '../utils/paging'
import type { Paged } from './bearing'

/** 商城商品类别（与 API MallItemCategory 对齐） */
export const MALL_CATEGORY = {
  /** 置顶卡：把在售商品在型号商家列表置顶 N 小时 */
  PIN_CARD: 1,
  /** 寻货次数包（预留未实装） */
  SOURCING_PACK: 2,
  /** 实物礼品（预留未实装） */
  GIFT: 3
} as const

/** 订单状态（与 API MallOrderStatus 对齐） */
export const MALL_ORDER_STATUS = {
  PENDING: 0,
  FULFILLED: 1,
  FAILED: 2,
  REFUNDED: 3
} as const

/** 商城目录条目（价格已按闪购窗口结算） */
export interface MallItem {
  id: string
  key: string
  name: string
  description: string
  icon: string
  category: number
  /** 生效价（闪购窗口内=闪购价） */
  price: number
  /** 闪购期内的常规价（划线价展示） */
  originalPrice?: number | null
  flashing: boolean
  flashEnd?: string | null
  durationHours?: number | null
  /** -1=不限量 */
  stock: number
  soldCount: number
  soldOut: boolean
  /** v2.4.0 挂礼：归属商户名（"来自 XX 商家"） */
  ownerMerchantName?: string | null
  /** v2.10.0 寻货置顶：置顶对象类型（1=商品·商家金定价 / 2=寻货需求·积分定价） */
  targetKind?: number
  /** v3.2.1 商品形态（1=实物礼品 / 2=服务权益），实物与置顶卡展示口径不同 */
  kind?: number
}

/** 商城目录（含余额，供三态按钮：兑换 / 积分不足去赚） */
export interface MallCatalog {
  items: MallItem[]
  balance: number
}

/** 兑换结果 */
export interface MallRedeemResult {
  orderId?: string | null
  pointsSpent: number
  pinnedUntil?: string | null
}

/** 兑换订单条目 */
export interface MallOrder {
  id: string
  itemKey: string
  itemName: string
  pointsSpent: number
  status: number
  remark?: string | null
  createdAt: string
  fulfilledAt?: string | null
  // v2.4.0 实物礼品物流态（虚拟权益恒 0）
  shipStatus?: number
  shipTracking?: string | null
  shippedAt?: string | null
  receivedAt?: string | null
}

/** 拉取商城目录（含当前余额） */
export function getMallItems() {
  return request<MallCatalog>(API.MALL_ITEMS)
}

/**
 * 积分兑换。requestId 为客户端幂等键（同一次确认重复提交只扣一次），
 * 调用方生成一次并复用；失败时 request 层抛出后端 message（积分不足/越权/非在售）
 */
export function redeemMallItem(itemId: string, targetRef?: string, requestId?: string, useTreasury = false) {
  return request<MallRedeemResult>(API.MALL_REDEEM, {
    method: 'POST',
    data: { itemId, targetRef: targetRef || null, requestId: requestId || null, useTreasury }
  })
}

/** 我的兑换订单（分页） */
export function getMallOrders(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  return request<Paged<MallOrder>>(`${API.MALL_ORDERS}?page=${page}&pageSize=${pageSize}`)
}

/**
 * 实物礼品兑换（v2.4.0 商家经济）：托管扣分 + 收货信息；
 * 失败（自兑排除/月限/积分不足）由 request 层抛出后端 message
 */
export function redeemGift(itemId: string, receiverName: string, receiverPhone: string, receiverAddress: string, requestId?: string, addressId?: string) {
  return request<MallRedeemResult>(API.MALL_REDEEM_GIFT, {
    method: 'POST',
    data: { itemId, receiverName, receiverPhone, receiverAddress, requestId: requestId || null, addressId: addressId || null }
  })
}

/** 确认收货（买家）：触发积分结算进商家金库 */
export function confirmReceipt(orderId: string) {
  return request<{ settled: number }>(API.MALL_CONFIRM_RECEIPT(orderId), { method: 'POST', data: {} })
}

// ============ v2.14.0 商城导购：货源流 ============

/** 货源流条目（对齐 BFF MallFeedItem）：一条=某商家在某轴承上的在售货源，商品卡数据源 */
export interface MallFeedItem {
  id: string
  merchantId: string
  merchantName?: string | null
  merchantGrade?: string | null
  merchantIsVerified: boolean
  bearingId: string
  bearingPartNumber: string
  bearingOldNumber?: string | null
  bearingTypeName?: string | null
  brandName?: string | null
  dimensions?: string | null
  image3DUrl?: string | null
  image2DUrl?: string | null
  /** v1.7.56 商家实拍图（属于该商家的这件商品，最多 3 张，首个为首图） */
  merchantImageUrls?: string[] | null
  /** v1.7.56 展示封面：商家首图优先，无商家图时回退型号主图 */
  coverImageUrl?: string | null
  priceDescription?: string | null
  isPriceVisible: boolean
  numericPrice?: number | null
  /** v2.15.0 状态统一：销售态 0=已下架/1=出售中/2=补货中 */
  saleState: number
  restockEta?: string | null
  /** 库存/起订/商家备注（商品详情端点下发；货源流卡片不返回，恒为 null） */
  stockDescription?: string | null
  minOrderDescription?: string | null
  remarks?: string | null
}

/** 商品详情里的商家摘要（对齐 BFF MallItemMerchant） */
export interface MallItemMerchant {
  id: string
  name: string
  logoUrl?: string | null
  grade?: string | null
  isVerified: boolean
  phone?: string | null
}

/** 商城商品详情（对齐 BFF MallItemDetail）：商家 x 商品维度单品 */
export interface MallItemDetail {
  item: MallFeedItem
  merchant: MallItemMerchant
  bearingDescription?: string | null
  brandDescription?: string | null
}

/** 拉取商城商品详情（匿名可访问） */
export function getMallItemDetail(id: string) {
  return request<MallItemDetail>(API.MALL_MERCHANT_ITEM(id), { auth: false })
}

/** 货源流查询参数（品牌/类型/尺寸/类别过滤 + 排序分页） */
export interface MallFeedParams {
  keyword?: string
  brandId?: string
  bearingTypeId?: string
  category?: number
  minInnerDiameter?: number
  maxInnerDiameter?: number
  minOuterDiameter?: number
  maxOuterDiameter?: number
  minWidth?: number
  maxWidth?: number
  sortBy?: 'price' | 'viewcount' | 'created'
  sortOrder?: 'asc' | 'desc'
  page?: number
  pageSize?: number
}

/** 拉取商城货源流（商品瀑布流，匿名可访问） */
export function getMallFeed(params: MallFeedParams) {
  const qs = buildQuery({
    keyword: params.keyword,
    brandId: params.brandId,
    bearingTypeId: params.bearingTypeId,
    category: params.category,
    minInnerDiameter: params.minInnerDiameter,
    maxInnerDiameter: params.maxInnerDiameter,
    minOuterDiameter: params.minOuterDiameter,
    maxOuterDiameter: params.maxOuterDiameter,
    minWidth: params.minWidth,
    maxWidth: params.maxWidth,
    sortBy: params.sortBy,
    sortOrder: params.sortOrder,
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20
  })
  return request<Paged<MallFeedItem>>(`${API.MALL_FEED}?${qs}`, { auth: false })
}

/** 统一货架条目（v3.0.0，BFF /mobile/mall/offers）：kind 1=轴承 2=实物 3=服务权益 */
export interface MallOfferItem {
  offerId: string
  sourceType: number
  sourceId: string
  sellerType: number
  kind: number
  title: string
  coverImage?: string | null
  priceMode: number
  cashPrice?: number | null
  pointsPrice?: number | null
  pointsDeductCap?: number | null
  stock?: number | null
}

/** 拉取统一货架（匿名可读；可按品类/卖家过滤） */
export function getMallOffers(params: { kind?: number; sellerType?: number; keyword?: string; page?: number; pageSize?: number } = {}) {
  const qs = buildQuery({
    kind: params.kind,
    sellerType: params.sellerType,
    keyword: params.keyword,
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20
  })
  return request<Paged<MallOfferItem>>(`${API.MALL_OFFERS}?${qs}`, { auth: false })
}

/** 权益详情（v3.0.0，BFF /mobile/mall/benefits/{id}）：服务类商品单条 */
export interface MallBenefitDetail {
  id: string
  key: string
  name: string
  description: string
  icon: string
  kind: number
  issuerType: number
  pointsPrice: number
  durationHours?: number | null
  targetKind?: number | null
  stock: number
  soldCount: number
  sellable: boolean
}

/** 拉取权益详情（匿名可读） */
export function getBenefit(id: string) {
  return request<MallBenefitDetail>(API.MALL_BENEFIT(id), { auth: false })
}

/** 拉取权益目录（v3.1.0，匿名可读）：服务权益与实物礼品，字段与 MallItem 对齐 */
export function getBenefits() {
  return request<MallItem[]>(API.MALL_BENEFITS, { auth: false })
}
