/**
 * 个人业务服务层：资料、收藏、关注、浏览历史的查询与写操作。
 * 全部经 BFF /mobile 代理（写操作走 /mobile/me/*，透传用户 access token）。
 */
import { request, ensureAccessToken } from './request'
import { API, getBaseUrl } from './config'
import { DEFAULT_PAGE_SIZE } from '../utils/paging'
import { uploadFileNormalized } from './upload'

/** BFF 分页包装（与 API PagedResult 对齐） */
export interface Paged<T> {
  items: T[]
  totalCount: number
  page: number
  pageSize: number
}

/** 写操作统一响应 */
export interface OpResult {
  success: boolean
  message?: string
}

/** 收藏项（嵌套轴承摘要，对齐 BFF FavoriteBearing） */
export interface FavoriteItem {
  id: string
  createdAt: string
  // 改动说明（v2.12.0）：补 3D/2D 图 URL——收藏行显示轴承真图（3D 优先、2D 兜底、皆无出默认图标）
  bearing: { id: string; partNumber: string; brandName?: string; bearingType?: string; image3DUrl?: string; image2DUrl?: string }
}

/** 关注项（嵌套商家摘要） */
export interface FollowedItem {
  id: string
  createdAt: string
  // 改动说明（v2.12.0 修复）：字段名对齐 API/BFF 实际输出 logoUrl（原误写 logo 恒 undefined，
  // 关注行永远回退 store 占位图标）——关注行显示商家真实 logo
  merchant: { id: string; name: string; companyName?: string; isVerified: boolean; logoUrl?: string }
}

/** 轴承浏览历史条目 */
export interface BearingHistoryItem {
  id: string
  bearingId: string
  bearingPartNumber: string
  brandName?: string
  viewedAt: string
  viewCount: number
}

/** 商家浏览历史条目 */
export interface MerchantHistoryItem {
  id: string
  merchantId: string
  merchantName: string
  companyName?: string
  viewedAt: string
  viewCount: number
}

/** 聚合用户资料（Identity 账号信息 + API 业务资料） */
export interface ProfileInfo {
  id: string
  userName: string
  phoneNumber: string
  nickname?: string
  avatar?: string
  occupation?: number
  companyName?: string
  industry?: string
  // 改动说明：移除 merchantId/merchantName —— 后端已废弃并删除 User.MerchantId 单值列，
  //   profile 不再返回所属商户；商户身份/列表经成员表接口获取
  /** 默认商户 Id（v1.4.28）：商户 Tab 直达与冷启动优先级 */
  defaultMerchantId?: string | null
  favoriteCount: number
  followCount: number
  isActive: boolean
  createdAt: string
  lastLoginAt: string
}

/** 资料编辑请求体（全部可选，部分更新） */
export interface ProfileUpdateBody {
  nickname?: string
  avatar?: string
  occupation?: number
  companyName?: string
  industry?: string
}

/** 获取用户 profile（聚合） */
export async function getProfile() {
  return request<ProfileInfo>(API.PROFILE)
}

/** 设置默认商户（v1.4.28）：账号级偏好，服务端校验在职成员关系 */
export async function setDefaultMerchant(merchantId: string) {
  return request<OpResult>(API.DEFAULT_MERCHANT, { method: 'PUT', data: { merchantId } })
}

/**
 * 保存我的页快捷卡片（v1.9.0）：最多 7 个功能键，空数组表示清空（只留「全部功能」）。
 * 返回服务端规范化后的列表（去重、去空白、保序）。
 */
export async function updateMyGridKeys(keys: string[]) {
  return request<{ success: boolean; myGridKeys: string[] }>(API.MY_GRID_KEYS, { method: 'PUT', data: { keys } })
}

/** 更新个人信息（BFF 双写 Identity + 业务库） */
export async function updateProfile(body: ProfileUpdateBody) {
  return request<OpResult>(API.PROFILE_UPDATE, { method: 'PUT', data: body })
}

/**
 * 设置/修改登录密码（BFF 代理 Identity /api/account/me/change-password）。
 * 改动说明（验证码改密）：验证凭据由当前密码换成短信验证码 verifyCode，
 * Identity 按 type=reset_password 一次性消费校验；不再传 currentPassword。
 */
export async function changePassword(verifyCode: string, newPassword: string, confirmNewPassword: string) {
  return request<OpResult>(API.CHANGE_PASSWORD, {
    method: 'POST',
    data: { verifyCode, newPassword, confirmNewPassword }
  })
}

/**
 * 改密流程的验证码暂存（验证码页 → 设置新密码页跨页传递）。
 * 改动说明（验证码改密）：只放内存不进 URL/持久化——App 中途被杀即失效，
 * 用户回到验证码页重发即可；取用即清空，防重复消费。
 */
let pendingChangePasswordCode = ''

/** 存入改密验证码（验证码页"下一步"时调用） */
export function setPendingChangePasswordCode(code: string) {
  pendingChangePasswordCode = code
}

/** 取出并清空改密验证码（设置新密码页"保存"时调用） */
export function takePendingChangePasswordCode() {
  const c = pendingChangePasswordCode
  pendingChangePasswordCode = ''
  return c
}

/**
 * 注销账户（v1.7.12）：服务端真注销——唯一管理员商户拦截（message 带商户名引导先转让）、
 * 其余成员关系清理、待确认邀请作废、通知清空、Identity 禁用与全设备令牌吊销；
 * 成功后本地仍需 logout 清缓存。30 天冷静期后数据匿名化。
 */
/** 应用偏好（首页模式与推送订阅，登录态） */
export interface AppPreferences {
  homeMode?: string | null
  pushEnabled?: boolean | null
}

/** 读取应用偏好：未设置返回 null，客户端按本地或默认值处理 */
export function getAppPreferences() {
  return request<AppPreferences>(API.APP_PREFERENCES)
}

/** 保存应用偏好：只更新传入字段 */
export function saveAppPreferences(body: { homeMode?: string; pushEnabled?: boolean }) {
  return request<AppPreferences>(API.APP_PREFERENCES, { method: 'PUT', data: body })
}

export async function deactivateAccount() {
  return request<OpResult>(API.ACCOUNT_DEACTIVATE, { method: 'POST' })
}

/**
 * 上传本地头像图片（相册选图后的临时路径）。
 * 走 uploadFileNormalized multipart 旁路（不经 request 拦截器），
 * 故先 ensureAccessToken 保证冷启动场景 token 可用。
 */
export async function uploadAvatar(filePath: string): Promise<OpResult & { url?: string }> {
  const token = await ensureAccessToken()
  // 改动说明（v1.7.1）：改走归一化上传——RN 端 Taro.uploadFile 回调吐原生 fetch Response
  //   （无 statusCode/data），旧实现 JSON.parse(res.data) 恒抛"上传响应解析失败"
  const res = await uploadFileNormalized({
    url: `${getBaseUrl()}${API.AVATAR_UPLOAD}`,
    filePath,
    timeout: 60000,
    header: token ? { Authorization: `Bearer ${token}` } : {}
  })
  try {
    const data = JSON.parse(res.data)
    return { success: data.success === true, message: data.message, url: data.url }
  } catch {
    return { success: false, message: '上传响应解析失败' }
  }
}

/** 获取收藏列表 */
export async function getFavorites(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  return request<Paged<FavoriteItem>>(`${API.FAVORITES}?page=${page}&pageSize=${pageSize}`)
}

/** 获取关注列表 */
export async function getFollowedMerchants(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  return request<Paged<FollowedItem>>(`${API.FOLLOWED}?page=${page}&pageSize=${pageSize}`)
}

/** 收藏/取消收藏轴承 */
export async function toggleFavorite(bearingId: string, favorited: boolean): Promise<OpResult> {
  if (favorited) {
    return await request<OpResult>(API.FAVORITE_TOGGLE(bearingId), { method: 'DELETE' })
  }
  return await request<OpResult>(API.FAVORITE_TOGGLE(bearingId), { method: 'POST' })
}

/** 查询是否已收藏（未登录/失败按未收藏处理，不抛出） */
export async function checkFavorite(bearingId: string): Promise<boolean> {
  try {
    const r = await request<{ isFavorited: boolean }>(API.FAVORITE_CHECK(bearingId))
    return !!r?.isFavorited
  } catch {
    return false
  }
}

/** 关注/取消关注商家 */
export async function toggleFollow(merchantId: string, followed: boolean): Promise<OpResult> {
  if (followed) {
    return await request<OpResult>(API.FOLLOW_TOGGLE(merchantId), { method: 'DELETE' })
  }
  return await request<OpResult>(API.FOLLOW_TOGGLE(merchantId), { method: 'POST' })
}

/** 查询是否已关注 */
export async function checkFollow(merchantId: string): Promise<boolean> {
  try {
    const r = await request<{ isFollowed: boolean }>(API.FOLLOW_CHECK(merchantId))
    return !!r?.isFollowed
  } catch {
    return false
  }
}

/** 轴承浏览历史（分页） */
export async function getBearingHistory(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  return request<Paged<BearingHistoryItem>>(`${API.HISTORY_BEARINGS}?page=${page}&pageSize=${pageSize}`)
}

/** 商家浏览历史（分页） */
export async function getMerchantHistory(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  return request<Paged<MerchantHistoryItem>>(`${API.HISTORY_MERCHANTS}?page=${page}&pageSize=${pageSize}`)
}

/** 上报轴承浏览（详情页进入时调用；尽力而为，失败静默） */
export function recordBearingView(bearingId: string) {
  request<OpResult>(API.HISTORY_RECORD_BEARING(bearingId), { method: 'POST' }).catch(() => { /* 上报失败不影响浏览 */ })
}

/** 上报商家浏览 */
export function recordMerchantView(merchantId: string) {
  request<OpResult>(API.HISTORY_RECORD_MERCHANT(merchantId), { method: 'POST' }).catch(() => {})
}

/** 删除单条轴承浏览历史 */
export async function deleteBearingHistory(bearingId: string) {
  return request<OpResult>(API.HISTORY_RECORD_BEARING(bearingId), { method: 'DELETE' })
}

/** 删除单条商家浏览历史 */
export async function deleteMerchantHistory(merchantId: string) {
  return request<OpResult>(API.HISTORY_RECORD_MERCHANT(merchantId), { method: 'DELETE' })
}

/** 清空浏览历史 */

/** 批量取消收藏（v2.12.0 列表多选），返回成功数 */
export async function batchRemoveFavorites(bearingIds: string[]): Promise<number> {
  const r = await request<{ success: boolean; affected: number }>(API.FAVORITES_BATCH_REMOVE, { method: "POST", data: { ids: bearingIds } })
  return (r as any)?.affected ?? 0
}

/** 批量取消关注（v2.12.0 列表多选），返回成功数 */
export async function batchRemoveFollows(merchantIds: string[]): Promise<number> {
  const r = await request<{ success: boolean; affected: number }>(API.FOLLOWS_BATCH_REMOVE, { method: "POST", data: { ids: merchantIds } })
  return (r as any)?.affected ?? 0
}

/** 批量删除浏览历史（v2.12.0 列表多选；两组目标 ID 各删一张表），返回成功数 */
export async function batchDeleteHistory(bearingIds: string[], merchantIds: string[]): Promise<number> {
  const r = await request<{ success: boolean; affected: number }>(API.HISTORY_BATCH_DELETE, { method: "POST", data: { bearingIds, merchantIds } })
  return (r as any)?.affected ?? 0
}
export async function clearHistory() {
  return request<OpResult>(API.HISTORY_CLEAR, { method: 'DELETE' })
}
// ============ 信息纠错（v1.7.14） ============

/** 可纠错字段选项（键+中文名+当前值，后端与审批可应用字段严格一致） */
export interface CorrectionFieldOption {
  key: string
  label: string
  currentValue: string | null
}

/** 我的纠错条目 */
export interface CorrectionItem {
  id: string
  targetType: string
  targetDisplay: string
  fieldName: string
  fieldDisplayName: string
  originalValue: string | null
  suggestedValue: string
  reason: string | null
  submittedAt: string
  status: string
  reviewComment: string | null
}

/** 拉取目标实体的可纠错字段清单（纠错表单数据源） */
export async function getCorrectionFields(targetType: 'Bearing' | 'Merchant', targetId: string) {
  return request<CorrectionFieldOption[]>(API.CORRECTION_FIELDS(targetType, targetId))
}

/** 提交纠错（轴承/商家共用体，返回 success+message，去重/校验失败原因经 message 透传） */
export async function submitCorrection(targetType: 'Bearing' | 'Merchant', targetId: string, body: { fieldName: string; suggestedValue: string; reason?: string }) {
  const url = targetType === 'Bearing' ? API.CORRECTION_SUBMIT_BEARING(targetId) : API.CORRECTION_SUBMIT_MERCHANT(targetId)
  return request<OpResult>(url, { method: 'POST', data: body })
}

/** 我的纠错列表（分页） */
export async function getMyCorrections(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  return request<Paged<CorrectionItem>>(`${API.MY_CORRECTIONS}?page=${page}&pageSize=${pageSize}`)
}

// ============ 意见反馈（v1.7.58） ============

/** 反馈分类选项（值与 API FeedbackCategory 枚举一致） */
export const FEEDBACK_CATEGORIES = [
  { value: 0, label: '功能建议' },
  { value: 1, label: '问题反馈' },
  { value: 2, label: '内容举报' },
  { value: 3, label: '其他' }
]

/** 我的反馈条目（对齐 BFF /mobile/me/feedback 返回字段） */
export interface FeedbackItem {
  id: string
  category: string
  categoryText: string
  content: string
  imageUrls: string[]
  status: string
  statusText: string
  adminReply: string | null
  repliedAt: string | null
  createdAt: string
}

/**
 * 上传一张反馈附件图片（最多 3 张、单张 ≤5MB，服务端校验）
 * 走 multipart 旁路（不经 request 拦截器），上传成功后把相对媒体键随反馈一起提交
 */
export async function uploadFeedbackImage(filePath: string): Promise<OpResult & { url?: string }> {
  const token = await ensureAccessToken()
  const res = await uploadFileNormalized({
    url: `${getBaseUrl()}${API.FEEDBACK_IMAGE_UPLOAD}`,
    filePath,
    timeout: 60000,
    header: token ? { Authorization: `Bearer ${token}` } : {}
  })
  try {
    const data = JSON.parse(res.data)
    return { success: data.success === true, message: data.message, url: data.url }
  } catch {
    return { success: false, message: '上传响应解析失败' }
  }
}

/** 提交意见反馈（内容 5 到 1000 字，每人每日有限额，失败原因经 message 透传） */
export async function submitFeedback(body: { category: number; content: string; imageUrls?: string[]; contact?: string }) {
  return request<OpResult>(API.FEEDBACK, { method: 'POST', data: body })
}

/** 我的意见反馈列表（分页，含处理状态与管理员回复） */
export async function getMyFeedbacks(page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  return request<Paged<FeedbackItem>>(`${API.FEEDBACK}?page=${page}&pageSize=${pageSize}`)
}