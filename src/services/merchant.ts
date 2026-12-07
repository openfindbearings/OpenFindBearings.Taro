// 商家服务：搜索、详情、在售轴承、入驻申请与状态（入驻需登录，走 BFF 代理）
import { request, getToken } from './request'
import { API, buildQuery, getBaseUrl } from './config'
import { DEFAULT_PAGE_SIZE } from '../utils/paging'
import { getCurrentMerchantId } from './merchantContext'
import { uploadFileNormalized } from './upload'
import { pickImagePath } from './pickImage'
import type { Paged } from './bearing'
// 改动说明（v1.7.2）：本文件十余处返回类型引用 OpResult 但从未 import（定义在 user.ts），
//   Metro 不做类型检查所以运行时未爆雷，tsc --noEmit 报 Cannot find name——补 import 消掉
import type { OpResult } from './user'

/** 商户成员角色码 → 中文（唯一来源，v2.13.2 收敛：商户页与 RN 切换器各写一份） */
export function merchantRoleLabel(role?: string | null): string {
  if (role === 'MerchantAdmin') return '管理员'
  if (role === 'MerchantStaff') return '员工'
  return ''
}

/** 商户类型（与 API MerchantType 对齐：1生产厂家/2授权经销商/3分销商/4贸易商）。
 *  改动说明（v2.13.2 收敛）：商户资料页与入驻申请页各写一份，统一于此（含枚举名 name 供回填解析） */
export const MERCHANT_TYPES = [
  { value: 1, label: '生产厂家', name: 'Manufacturer' },
  { value: 2, label: '授权经销商', name: 'AuthorizedDealer' },
  { value: 3, label: '分销商', name: 'Distributor' },
  { value: 4, label: '贸易商', name: 'Trader' },
] as const

/** 搜索结果项（对齐 BFF MerchantItem） */
export interface Merchant {
  id: string
  name: string
  companyName?: string | null
  type?: string | null
  isVerified: boolean
  status?: string | null
  productCount?: number | null
  logoUrl?: string | null
  /** v1.7.60 互联网数据展示：无账号的互联网来源商家（与平台认证商家区分） */
  isInternetSource?: boolean
  /** v1.7.62 徽章统一：商家牌级（枚举名 Ordinary/Bronze/Silver/Gold），搜索列表展示等级徽章用 */
  grade?: string | null
  /** v1.7.62 徽章统一：牌级中文展示名（普通/铜牌/银牌/金牌） */
  gradeDisplay?: string | null
}

/** 商家详情（对齐 BFF MerchantDetail） */
export interface MerchantDetail {
  id: string
  name: string
  companyName?: string | null
  type?: string | null
  /** 类型中文展示名（v2.13.2 新增：详情页此前直接渲染枚举名英文） */
  typeDisplay?: string | null
  contactPerson?: string | null
  // v1.6.0 电话单轨：phone/mobile/email 移出公共查询面（号码只在寻货撮合达成后互给）
  address?: string | null
  isVerified: boolean
  status?: string | null
  grade?: string | null
  /** v2.5.0 商家经济：牌级中文展示（普通/铜牌/银牌/金牌，v2.18.0 牌级重构：认证为独立徽章不写进等级名），详情页信任徽章 */
  gradeDisplay?: string | null
  followerCount: number
  productCount: number
  logoUrl?: string | null
  /** v2.6.0 商家主页：当前用户是否该商家在职成员（"进入管理"横幅依据；匿名/非成员=false） */
  isMerchantMember?: boolean
  /** v2.6.0 商家主页：履约累计达成次数（勋章园卡"通关史"） */
  completedTaskCount?: number
  /** v1.7.60 互联网数据展示：互联网来源商家（无账号、未认证，联系方式按公开数据口径展示） */
  isInternetSource?: boolean
  /** v1.7.60 互联网来源商家的公开联系方式（手机已由服务端脱敏、固话原样）；认证商家恒为空 */
  contact?: MerchantContact | null
  /** 评价平均分（v1.0.0 评价系统；不足最少样本数时为空） */
  ratingAverage?: number | null
  /** 已发布评价条数 */
  ratingCount?: number
  /** 高频评价标签（最多 3 个） */
  topTags?: string[]
  /** v1.0.1：当前用户在该商家待评价的成交数（未登录 0） */
  pendingReviewCount?: number
}

/** 商家公开联系方式（v1.7.60，仅互联网来源商家下发） */
export interface MerchantContact {
  contactPerson?: string | null
  phone?: string | null
  mobile?: string | null
  email?: string | null
  address?: string | null
}

/** 商家在售轴承项（对齐 BFF MerchantBearingItem）。
 *  改动说明（v2.13.2 幻影字段修复）：oldNumber/innerDiameter/outerDiameter/width/price 在 BFF 上游不存在，
 *  对齐 bearingOldNumber/dimensions/priceDescription（服务端 MerchantBearingDto 真实字段名） */
export interface MerchantBearing {
  bearingId: string
  bearingPartNumber: string
  bearingOldNumber?: string | null
  bearingTypeName?: string | null
  brandName?: string | null
  dimensions?: string | null
  priceDescription?: string | null
  /** v2.15.0 状态统一：销售态 0=已下架/1=出售中/2=补货中（替代 isOnSale） */
  saleState: number
  /** v1.7.56 商家实拍首图：店铺页商品列表优先用它，缺失则回退型号主图 */
  coverImageUrl?: string | null
}

/** 商户入驻状态项（对齐 BFF MerchantApplicationItem） */
export interface MerchantApplication {
  merchantId: string
  merchantName: string
  /** Pending 待审核 / Active 已生效 / Suspended 已拒绝 */
  status: string
  rejectReason?: string | null
  /** MerchantAdmin / MerchantStaff */
  role?: string
  isVerified: boolean
  /** 已主动申请认证（v1.7.3：商户卡"申请认证"按钮态，Admin 认证后清除） */
  verifyRequested?: boolean
  /** 商户 Logo 相对/绝对 URL（改动说明：TabBar/切换器显示当前商户头像） */
  logoUrl?: string | null
}

/** 入驻发现搜索项（对齐 BFF ClaimableMerchantItem；v1.7.4 全量匹配 + 认领可行性标记）
 *  改动说明：三个标记字段仅搜索结果列表消费；认领流程手工构造"选中商户"时可省略，故设为可选 */
export interface ClaimableMerchant {
  id: string
  name: string
  companyName?: string | null
  type?: string
  /** 类型中文展示名（v2.13.2：type 语义统一为枚举名，展示改用此字段） */
  typeDisplay?: string
  /** 可认领（未认证+无在职成员+无提名锁定） */
  isClaimable?: boolean
  /** 当前用户已是该商户在职成员（去管理入口） */
  isMine?: boolean
  /** 状态文案：可认领 / 我的商户 / 已入驻 / 审核中 / 已认证 */
  statusText?: string
}

/** 入驻申请详情（对齐 BFF ApplicationDetailItem，v1.6.0 新增：被拒重提表单预填源） */
export interface ApplicationDetail {
  merchantId: string
  merchantName: string
  status: string
  rejectReason?: string | null
  /** self / claim / nomination / none（前端据此决定编辑页形态） */
  applicationMode: string
  role: string
  type: number
  companyName?: string | null
  unifiedSocialCreditCode?: string | null
  contactPerson?: string | null
  phone?: string | null
  mobile?: string | null
  email?: string | null
  address?: string | null
  description?: string | null
  logoUrl?: string | null
  /** 随单证照材料（v1.7.0：被拒重提页回显与"缺什么补什么"指引） */
  documents?: MerchantDocumentItem[] | null
}

/** 商户证照材料项（对齐 API PendingDocumentDto，1 执照 / 2 品牌授权书 / 3 厂房照） */
export interface MerchantDocumentItem {
  id: string
  merchantId: string
  merchantName?: string
  type: number
  typeName: string
  fileUrl: string
  /** Pending 待审核 / Approved 已通过 / Rejected 已拒绝 */
  status: string
  submitterName?: string
  submittedAt?: string
  reviewComment?: string | null
}

/** 随单材料提交项（对齐 BFF DocumentInput） */
export interface DocumentInput {
  type: number
  fileUrl: string
}

/** 入驻申请请求体（对齐 BFF ApplyRequest） */
export interface ApplyMerchantBody {
  mode?: 'self' | 'claim'
  claimMerchantId?: string
  name?: string
  type?: number
  contactPerson?: string
  phone?: string
  mobile?: string
  email?: string
  address?: string
  companyName?: string
  unifiedSocialCreditCode?: string
  description?: string
  /** v1.7.0 材料泛化：随单证照材料集合（原 licenseUrl 单字段废弃） */
  documents?: DocumentInput[]
}

/** 提名他人为管理员请求体（对齐 BFF NominateRequest） */
export interface NominateMerchantBody {
  nomineePhone?: string
  nomineeEmail?: string
  name?: string
  type?: number
  companyName?: string
  contactPerson?: string
  phone?: string
  mobile?: string
  email?: string
  address?: string
  initiatorJoins?: boolean
  // 改动说明：可选目标商家ID。为空=提名新建（后端建 Draft）；
  //   非空=提名认领某个已存在的未认证无主商家（后端不新建、成员审核通过时建）
  targetMerchantId?: string
}

/** 接受提名请求体（对齐 BFF AcceptNominationRequest） */
export interface AcceptNominationBody {
  contactPerson?: string
  phone?: string
  mobile?: string
  email?: string
  address?: string
  companyName?: string
  unifiedSocialCreditCode?: string
  description?: string
  /** v1.7.0 材料泛化：接受提名补资料时随单提交（原 licenseUrl 单字段废弃） */
  documents?: DocumentInput[]
}

/** 商户成员项（对齐 BFF MerchantStaffItem） */
export interface MerchantStaff {
  id: string
  nickname: string
  avatar?: string | null
  role?: string | null
  /** 是否当前登录用户本人（v1.7.3：API 权威标记——登录态 id 是 Identity sub 与成员 id 不同源，前端无法自判） */
  isSelf: boolean
  /** Active / Suspended / Invited（v1.7.4 邀请确认制：待确认邀请行） */
  status: string
  /** 待确认邀请行的邀请ID（撤销用；成员行为 null） */
  invitationId?: string | null
  /** 手机号（v1.7.8 成员详情面板展示；列表行不显示，同商户成员互见） */
  mobile?: string | null
  /** 加入时间（成员行；邀请行为 null，详情面板展示） */
  joinedAt?: string | null
}

/** 搜索商家 */
export function searchMerchants(params: { keyword?: string; verifiedOnly?: boolean; excludeInternet?: boolean; sortBy?: 'name' | 'productcount'; sortOrder?: 'asc' | 'desc'; page?: number; pageSize?: number }) {
  const qs = buildQuery({
    keyword: params.keyword,
    verifiedOnly: params.verifiedOnly == null ? undefined : String(params.verifiedOnly),
    // 改动说明（v1.7.52 邀请候选）：排除互联网来源商家——这类商家无账号、收不到站内信
    excludeInternet: params.excludeInternet == null ? undefined : String(params.excludeInternet),
    sortBy: params.sortBy,
    sortOrder: params.sortOrder,
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20
  })
  return request<Paged<Merchant>>(`${API.MERCHANTS_SEARCH}?${qs}`, { auth: false })
}

/** 商家详情 */
export function getMerchantDetail(id: string) {
  return request<MerchantDetail>(API.MERCHANT_DETAIL(id), { auth: false })
}

/** 商家在售轴承 */
/** 评价相关类型（v1.0.0） */
export interface MerchantReviewItem {
  id: string
  rating: number
  tags: string[]
  content?: string | null
  reviewerDisplayName: string
  publishedAt?: string | null
  createdAt: string
  /** 商家回复正文（无回复为 null，公开显示） */
  merchantReply?: string | null
  /** 商家回复时间（UTC） */
  merchantRepliedAt?: string | null
}

/**
 * 商家已发布评价列表（匿名可读）
 */
export function getMerchantReviews(id: string, page = 1, pageSize = 10) {
  return request<{ items: MerchantReviewItem[]; total: number }>(
    `${API.MERCHANT_REVIEWS(id)}?page=${page}&pageSize=${pageSize}`,
    { auth: false }
  )
}

/**
 * 商家回复评价（v1.0.0 评价回复）：仅评价所属商户在职成员可回复，回复公开显示。
 */
export function replyReview(id: string, content: string) {
  return request<{ reviewId: string; merchantReply: string; merchantRepliedAt?: string | null }>(
    API.MERCHANT_REVIEW_REPLY(id),
    { method: 'POST', data: { content } }
  )
}

/**
 * 提交评价（成交回执后）
 */
export function submitReview(demandId: string, body: { rating: number; tags?: string[]; content?: string; isAnonymous?: boolean }) {
  return request<{ status: string; reviewId: string }>(API.SOURCING_DEMAND_REVIEW(demandId), { method: 'POST', data: body })
}

/** 待评价项（v1.0.1 提取为命名类型，待评价页复用） */
export interface PendingReviewItem {
  demandId: string
  partNumber: string
  brand?: string | null
  merchantId: string
  merchantName?: string | null
  feedbackAt?: string | null
  daysLeft: number
}

/**
 * 我的待评价
 */
export function getMyPendingReviews() {
  return request<PendingReviewItem[]>(API.MY_PENDING_REVIEWS)
}

/**
 * 我提交的评价（含待审与驳回）
 */
export function getMyReviews(page = 1, pageSize = 10) {
  return request<{ items: Array<MerchantReviewItem & { status: number; rejectReason?: string | null; merchantName?: string | null }>; total: number }>(
    `${API.MY_REVIEWS}?page=${page}&pageSize=${pageSize}`
  )
}

/**
 * 举报评价
 */
export function reportReview(id: string, reasonType: number, reason?: string) {
  return request<{ message: string }>(API.REVIEW_REPORT(id), { method: 'POST', data: { reasonType, reason } })
}
export function getMerchantBearings(id: string) {
  return request<Paged<MerchantBearing>>(`${API.MERCHANT_BEARINGS(id)}?page=1&pageSize=${DEFAULT_PAGE_SIZE}`, { auth: false })
}

/** 提交入驻申请（self 新建 / claim 认领） */
export function applyMerchant(body: ApplyMerchantBody) {
  return request<{ merchantId: string; message?: string }>(API.MERCHANT_APPLY, { method: 'POST', data: body })
}

/** 查询当前用户在各商户的入驻状态 */
export function getMerchantApplication() {
  return request<MerchantApplication[]>(API.MERCHANT_APPLICATION)
}

/** 申请人自助撤回待审核的入驻申请（self 新建删店 / claim 认领退回公共池） */
export function withdrawApplication(merchantId: string) {
  return request<OpResult>(API.MERCHANT_WITHDRAW(merchantId), { method: 'POST' })
}

/** 商户自助关店（v1.7.15，任一在职管理员）：上游守卫文案（非管理员/状态不符）400 透传 */
export function closeMerchant(merchantId: string) {
  return request<OpResult>(API.MERCHANT_CLOSE(merchantId), { method: 'POST' })
}

/** 商户申请认证（v1.7.3，管理员）：材料不齐时后端 400 透传缺项引导文案 */
export function requestVerifyMerchant(merchantId: string) {
  return request<OpResult>(API.MERCHANT_VERIFY_REQUEST(merchantId), { method: 'POST' })
}

/** 查询入驻申请详情（被拒重提表单预填，v1.6.0 新增） */
export function getApplicationDetail(merchantId: string) {
  return request<ApplicationDetail>(API.MERCHANT_APPLICATION_DETAIL(merchantId))
}

/** 被拒后修改资料重新提交（v1.6.0 新增，字段同申请、不带 mode/claimMerchantId） */
export function resubmitApplication(merchantId: string, body: Omit<ApplyMerchantBody, 'mode' | 'claimMerchantId'>) {
  return request<{ merchantId: string; message?: string }>(API.MERCHANT_RESUBMIT(merchantId), { method: 'POST', data: body })
}

/** 删除被驳回的入驻申请（v1.6.0 新增，self 硬删 / claim 退回公共池） */
export function deleteApplication(merchantId: string) {
  return request<OpResult>(API.MERCHANT_DELETE_APPLICATION(merchantId), { method: 'POST' })
}

/** 认领搜索互联网数据商家 */
export function searchClaimableMerchants(params: { keyword?: string; page?: number; pageSize?: number }) {
  const qs = buildQuery({
    keyword: params.keyword,
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20
  })
  return request<Paged<ClaimableMerchant>>(`${API.MERCHANT_CLAIMABLE}?${qs}`)
}

/** 提名他人为管理员（入驻模式 B） */
export function nominateMerchant(body: NominateMerchantBody) {
  return request<{ code: string; message?: string }>(API.MERCHANT_NOMINATE, { method: 'POST', data: body })
}

/** 接受管理员提名（被提名人补资料并提交审核） */
export function acceptNomination(code: string, body: AcceptNominationBody) {
  return request<{ merchantId: string; message?: string }>(API.MERCHANT_NOMINATE_ACCEPT(code), { method: 'POST', data: body })
}

/** 待我接受的提名项（对齐 BFF PendingNominationItem） */
export interface PendingNomination {
  invitationCode: string
  merchantId: string
  merchantName: string
  companyName?: string | null
  createdAt: string
}

/** 查询待我接受的管理员提名（API 按 JWT 手机号匹配） */
export function getPendingNominations() {
  return request<PendingNomination[]>(API.MERCHANT_NOMINATIONS_PENDING)
}

/** 获取当前商户成员列表 */
export function getMerchantStaff() {
  return request<{ items: MerchantStaff[]; totalCount: number }>(`${API.MERCHANT_STAFF}?page=1&pageSize=100`)
}

/** 移除成员（管理员，v1.7.3：成员操作面板"移除"动作，比停用更彻底） */
export function removeMerchantMember(userId: string) {
  return request<OpResult>(API.MERCHANT_MEMBER_REMOVE(userId), { method: 'DELETE' })
}

/** 添加成员（v1.7.4 邀请确认制）：手机号/邮箱二选一，已注册用户转为待确认邀请（message 透传后端文案） */
export function addMerchantMember(body: { phone?: string; email?: string; role: string }) {
  return request<OpResult>(API.MERCHANT_STAFF, { method: 'POST', data: body })
}

/** 待我确认的员工邀请项（对齐 BFF PendingStaffInvitationItem，v1.7.4） */
export interface PendingStaffInvitation {
  invitationId: string
  merchantId: string
  merchantName: string
  role: string
  invitedByName?: string | null
  createdAt: string
}

/** 待我确认的员工邀请列表（v1.7.4：商户页横幅消费，按登录手机号匹配） */
export function getPendingStaffInvitations() {
  return request<PendingStaffInvitation[]>(API.MERCHANT_STAFF_INVITATIONS_PENDING)
}

/** 接受员工邀请（v1.7.4：建成员行入伙） */
export function acceptStaffInvitation(invitationId: string) {
  return request<OpResult>(API.MERCHANT_STAFF_INVITATION_ACCEPT(invitationId), { method: 'POST' })
}

/** 拒绝员工邀请（v1.7.4） */
export function declineStaffInvitation(invitationId: string) {
  return request<OpResult>(API.MERCHANT_STAFF_INVITATION_DECLINE(invitationId), { method: 'POST' })
}

/** 撤销员工邀请（v1.7.4，管理员对"已邀请"行操作） */
export function revokeStaffInvitation(invitationId: string) {
  return request<OpResult>(API.MERCHANT_STAFF_INVITATION_REVOKE(invitationId), { method: 'POST' })
}

/** 停用成员（管理员） */export function suspendMerchantMember(userId: string) {
  return request<OpResult>(API.MERCHANT_MEMBER_SUSPEND(userId), { method: 'POST' })
}

/** 恢复成员（管理员） */
export function activateMerchantMember(userId: string) {
  return request<OpResult>(API.MERCHANT_MEMBER_ACTIVATE(userId), { method: 'POST' })
}

/** 变更成员角色（管理员） */
export function changeMerchantMemberRole(userId: string, role: string) {
  return request<OpResult>(API.MERCHANT_MEMBER_ROLE(userId), { method: 'PUT', data: { role } })
}

/** 自家在售商品项（对齐 BFF MyMerchantBearingItem） */
export interface MerchantBearingItem {
  /** 关联主键（v1.7.3：编辑/上下架 busy 态定位用，区别于 bearingId） */
  id: string
  bearingId: string
  bearingPartNumber: string
  // 改动说明（v2.13.2 幻影字段修复）：oldNumber/innerDiameter/outerDiameter/width/price 在 BFF 上游不存在，
  //   对齐为 bearingOldNumber/dimensions/priceDescription（服务端 MerchantBearingDto 真实字段名）
  bearingOldNumber?: string | null
  bearingTypeName?: string | null
  brandName?: string | null
  dimensions?: string | null
  /** v2.15.0 状态统一：销售态 0=已下架/1=出售中/2=补货中 */
  saleState: number
  /** v1.7.3 编辑回填（对齐 BFF MyMerchantBearingItem 扩展字段） */
  restockEta?: string | null
  priceDescription?: string | null
  stockDescription?: string | null
  minOrderDescription?: string | null
  remarks?: string | null
  /** v2.15.0 状态统一：审核位 0=仓库中/1=审核中/2=已通过/3=已驳回 */
  reviewStatus: number
  /** 审核驳回理由（已驳回时下发） */
  approvalComment?: string | null
  /** v1.7.56 商家实拍图列表（最多 3 张，首个为首图），为空时展示层回退型号主图 */
  imageUrls?: string[] | null
  merchantImageUrls?: string[] | null
  /** v1.7.56 展示封面：商家首图优先，无商家图时为型号主图 */
  coverImageUrl?: string | null
}

/** v2.15.0 状态统一：销售态取值（与 API SaleState 对齐） */
export const SALE_STATE = { OFF_SHELF: 0, ON_SALE: 1, RESTOCKING: 2 } as const

/** v2.15.0 状态统一：审核位取值（与 API ListingReviewStatus 对齐） */
export const REVIEW_STATUS = { WAREHOUSE: 0, PENDING: 1, APPROVED: 2, REJECTED: 3 } as const

// 改动说明（v2.17.0 替代品字典化）：删除 InterchangeRef / MyInterchange 类型与
//   submitInterchange / getMyInterchanges 函数——替代关系改由平台维护，商家走"纠错"反馈

/** 获取自家在售商品列表（v2.15.0：筛选改用 reviewStatus 审核位 + onlyOnSale 出售中） */
export function getMyBearings(params: { page?: number; pageSize?: number; onlyOnSale?: boolean; reviewStatus?: number }) {
  const qs = buildQuery({
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
    onlyOnSale: params.onlyOnSale == null ? undefined : String(params.onlyOnSale),
    reviewStatus: params.reviewStatus == null ? undefined : String(params.reviewStatus)
  })
  return request<Paged<MerchantBearingItem>>(`${API.MERCHANT_BEARINGS_MINE}?${qs}`)
}

/** 添加在售商品 */
/** 添加在售商品（v1.7.3 断链修复：改为选平台已有型号 bearingId + 四项市场描述，对齐 BFF/API 契约；
    原 bearingPartNumber/price/stock 字段名与后端完全对不上，提交必失败） */
export function createMyBearing(body: { bearingId: string; priceDescription?: string; stockDescription?: string; minOrderDescription?: string; remarks?: string }) {
  return request<{ id: string; message?: string }>(API.MERCHANT_BEARINGS_MINE, { method: 'POST', data: body })
}

/** 编辑在售商品（v1.7.3 新增：改价格/库存/起订量描述与备注，改后重新进审核） */
export function updateMyBearing(id: string, body: { priceDescription?: string; stockDescription?: string; minOrderDescription?: string; remarks?: string }) {
  return request<OpResult>(API.MERCHANT_BEARING_UPDATE(id), { method: 'PUT', data: body })
}

/** 上架在售商品（id=关联主键 MerchantBearingId） */
export function putOnShelf(id: string) {
  return request<OpResult>(API.MERCHANT_BEARING_ON_SHELF(id), { method: 'POST' })
}

/** 下架在售商品（id=关联主键 MerchantBearingId） */
export function takeOffShelf(id: string) {
  return request<OpResult>(API.MERCHANT_BEARING_OFF_SHELF(id), { method: 'POST' })
}

/** 置为补货中（v1.7.21 三态，id=关联主键 MerchantBearingId）：有该型号暂时缺货，买家侧仍展示带徽标；eta 为预计到货自由文本 */
export function restockBearing(id: string, eta?: string) {
  const qs = eta ? `?eta=${encodeURIComponent(eta)}` : ''
  return request<OpResult>(`${API.MERCHANT_BEARING_RESTOCK(id)}${qs}`, { method: 'POST' })
}

/** 删除商品（v2.15.0 商家删除）：出售中/补货中需先下架，其余物理删除；失败抛后端 message */
export function deleteMyBearing(id: string) {
  return request<OpResult>(API.MERCHANT_BEARING_DELETE(id), { method: 'DELETE' })
}

/** 批量操作动作（v1.7.61）：pricePreview 只预演调价不落库 */
export type BatchBearingAction = 'onshelf' | 'offshelf' | 'restock' | 'pricePercent' | 'pricePreview' | 'delete'

/** 批量操作单件结果（对齐 BFF BatchBearingItemResult） */
export interface BatchBearingItemResult {
  id: string
  partNumber?: string | null
  success: boolean
  message?: string | null
  /** 调价前后文本（仅调价/预演返回） */
  oldPriceDescription?: string | null
  newPriceDescription?: string | null
}

/** 批量操作汇总结果（对齐 BFF BatchBearingResult） */
export interface BatchBearingResult {
  succeeded: number
  skipped: number
  results: BatchBearingItemResult[]
}

/**
 * 批量操作商品（v1.7.61）
 * 上架/下架/补货中/按百分比调价/删除，逐件返回成功或跳过原因；单次最多 100 件
 */
export function batchMyBearings(body: { action: BatchBearingAction; ids: string[]; percent?: number; restockEta?: string }) {
  return request<BatchBearingResult>(API.MERCHANT_BEARING_BATCH, { method: 'POST', data: body })
}

/** 商品实拍图操作结果（v1.7.56，对齐 BFF 图片端点返回） */
export interface BearingImageResult {
  success: boolean
  /** 操作后的完整图片列表，首个为首图 */
  imageUrls?: string[]
  message?: string
}

/**
 * 上传一张商品实拍图（v1.7.56）
 * 改动说明：图片属于商家的这件商品，不写型号主图；已上架商品改图后自动重新送审，
 * 审核通过前商城暂不展示。filePath 为空时先让用户选图。
 */
export async function uploadBearingImage(id: string, filePath?: string): Promise<BearingImageResult> {
  try {
    const path = filePath || await pickImagePath()
    if (!path) return { success: false, message: '已取消' }
    const r = await uploadFileNormalized({
      url: `${getBaseUrl()}${API.MERCHANT_BEARING_IMAGES(id)}`,
      filePath: path,
      header: uploadHeaders(getToken())
    })
    let body: any = null
    try { body = JSON.parse(r.data) } catch { body = null }
    if (r.statusCode >= 200 && r.statusCode < 300) {
      return { success: true, imageUrls: body?.imageUrls ?? [] }
    }
    return { success: false, message: body?.message || body?.detail || `上传失败（${r.statusCode || '网络异常'}）` }
  } catch (e) {
    return { success: false, message: uploadFailMessage(e) }
  }
}

/** 删除一张商品实拍图（v1.7.56）：按图片地址删除，已上架商品删图后重新送审 */
export function deleteBearingImage(id: string, url: string) {
  return request<BearingImageResult>(`${API.MERCHANT_BEARING_IMAGES(id)}?url=${encodeURIComponent(url)}`, { method: 'DELETE' })
}

/** 调整商品实拍图顺序（v1.7.56）：首项即首图 */
export function reorderBearingImages(id: string, urls: string[]) {
  return request<BearingImageResult>(API.MERCHANT_BEARING_IMAGE_ORDER(id), { method: 'PUT', data: { urls } })
}

/** 带当前商户上下文头的上传请求头 */
function uploadHeaders(token: string | null): Record<string, string> {
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(getCurrentMerchantId() ? { 'X-Merchant-Id': getCurrentMerchantId() as string } : {})
  }
}

/** 上传失败原因归一化：区分用户取消选图与网络/超时失败（RN 端两类都从 reject 冒出来，文案不能混）
 * 改动说明（临时诊断）：非取消类失败把原始错误一并带出，真机定位后收敛回友好文案 */
function uploadFailMessage(e: any): string {
  const msg = String((e && (e.errMsg || e.message)) || e || '')
  if (msg.toLowerCase().includes('cancel')) return '已取消'
  return `上传失败：${msg.slice(0, 120)}`
}

// 选择图片并按类型上传证照材料（v1.7.0 由"上传营业执照"泛化；建待审记录进 Admin 材料队列）
// 改动说明（v1.7.1）：选图改走 pickImagePath（RN 端 expo-image-picker，适配 Android 13 权限模型）
export async function submitDocument(type: number): Promise<OpResult> {
  try {
    const path = await pickImagePath()
    if (!path) return { success: false, message: '已取消' }
    const r = await uploadFileNormalized({
      url: `${getBaseUrl()}${API.MERCHANT_DOCUMENTS}`,
      filePath: path,
      // multipart 附带材料类型字段（1 执照 / 2 授权书 / 3 厂房照）
      formData: { type: String(type) },
      header: uploadHeaders(getToken())
    })
    return r.statusCode >= 200 && r.statusCode < 300
      ? { success: true, message: '材料已提交，等待审核' }
      : { success: false, message: r.statusCode ? `提交失败（${r.statusCode}）` : '提交失败（响应异常）' }
  } catch (e) {
    return { success: false, message: uploadFailMessage(e) }
  }
}

/** 当前商户证照材料列表（信息维护页"证照材料"区数据源，v1.7.0 新增） */
// 改动说明（v1.7.2 崩溃修复）：request 是普通函数没有 .get 方法——原 request.get(...)
//   运行时为 undefined，进信息维护页 useDidShow 一调即抛 "undefined is not a function"（RN 红屏根因）
export function getMyDocuments() {
  return request<MerchantDocumentItem[]>(API.MERCHANT_DOCUMENTS, { method: 'GET' })
}

/** 材料文件预上传（v1.7.0 新增）：入驻申请随单材料先传拿 URL，提交时并入 documents 数组 */
export async function uploadDocumentFile(): Promise<{ url?: string; message?: string }> {
  try {
    const path = await pickImagePath()
    if (!path) return { message: '已取消' }
    const r = await uploadFileNormalized({
      url: `${getBaseUrl()}${API.MERCHANT_DOCUMENTS}/upload`,
      filePath: path,
      header: uploadHeaders(getToken())
    })
    if (r.statusCode >= 200 && r.statusCode < 300) {
      try {
        const body = JSON.parse(r.data)
        return body?.success ? { url: body.url } : { message: body?.message || '上传失败' }
      } catch {
        return { message: '上传响应解析失败' }
      }
    }
    return { message: r.statusCode ? `上传失败（${r.statusCode}）` : '上传失败（响应异常）' }
  } catch (e) {
    return { message: uploadFailMessage(e) }
  }
}

/** 商户资料（对齐 BFF MerchantProfile，供信息维护页编辑回填） */
export interface MerchantProfile {
  id: string
  name: string
  companyName?: string | null
  type?: string | null
  contactPerson?: string | null
  phone?: string | null
  mobile?: string | null
  email?: string | null
  address?: string | null
  logoUrl?: string | null
  website?: string | null
  unifiedSocialCreditCode?: string | null
  description?: string | null
  businessScope?: string | null
  isVerified: boolean
  status?: string | null
}

/** 更新商户资料请求体（null/undefined 字段后端保留原值；type 为数字枚举值） */
export interface UpdateMerchantProfileBody {
  name?: string
  companyName?: string
  englishName?: string
  unifiedSocialCreditCode?: string
  type?: number
  description?: string
  businessScope?: string
  logoUrl?: string
  website?: string
  contactPerson?: string
  phone?: string
  mobile?: string
  email?: string
  address?: string
}

/** 读取当前商户资料（维护页初始化，走 X-Merchant-Id 上下文） */
export function getMerchantProfile() {
  return request<MerchantProfile>(API.MERCHANT_PROFILE)
}

/** 更新当前商户资料（需商户管理员） */
export function updateMerchantProfile(body: UpdateMerchantProfileBody) {
  return request<OpResult>(API.MERCHANT_PROFILE, { method: 'PUT', data: body })
}

/**
 * 选择图片并上传商户 Logo：返回可访问绝对 URL（不直接落库，保存资料时随 profile.logoUrl 写入）。
 * 改动说明：仿 submitDocument 的 multipart 旁路，带 X-Merchant-Id 当前商户上下文头。
 */
export async function uploadMerchantLogo(): Promise<{ success: boolean; url?: string; message?: string }> {
  try {
    const path = await pickImagePath()
    if (!path) return { success: false, message: '已取消' }
    const r = await uploadFileNormalized({
      url: `${getBaseUrl()}${API.MERCHANT_LOGO}`,
      filePath: path,
      header: uploadHeaders(getToken())
    })
    if (r.statusCode >= 200 && r.statusCode < 300) {
      try {
        const d = JSON.parse(r.data)
        const url = d?.url ?? d?.data?.url
        if (url) return { success: true, url }
        return { success: false, message: d?.message || '上传失败' }
      } catch {
        return { success: false, message: '上传响应解析失败' }
      }
    }
    return { success: false, message: r.statusCode ? `上传失败（${r.statusCode}）` : '上传失败（响应异常）' }
  } catch (e) {
    return { success: false, message: uploadFailMessage(e) }
  }
}
