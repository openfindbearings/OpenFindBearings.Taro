import Taro from '@tarojs/taro'
import { getBaseUrl, API } from './config'
import { getItem, setItem, removeItem } from '../utils/storage'
import { getDeviceId } from '../utils/device'
import { getCurrentMerchantId } from './merchantContext'
import * as biometric from './biometric'

/** BFF 认证扁平响应结构 */
interface BffAuthBody {
  success?: boolean
  accessToken?: string
  refreshToken?: string
  expiresIn?: number
  code?: string
  message?: string
}

/** 通用错误响应结构（BFF 失败体 {success:false, code, message, ...扩展字段}） */
interface ApiErrorBody {
  code?: string
  message?: string
  [key: string]: unknown
}

/**
 * 令牌存储策略（安全约束）：
 * - access_token 仅存内存（不落盘，降低被静态分析/备份读取风险）
 * - refresh_token 持久化（换设备重装后凭它静默续期；配合 device_id 绑定）
 * 改动说明：原实现把 access 也落盘（TOKEN_KEY），现改为仅内存；冷启动 access 为空，
 * 首个受保护请求命中 401 → 自动刷新一次 → 重放，无需启动即刷新。
 */
const REFRESH_KEY = 'refresh_token'
let accessToken: string | null = null
/**
 * 改动说明（指纹登录）：refresh token 的内存副本。
 * 冷启动时由安全存储（会弹指纹）或明文存储读出后驻留内存，
 * 运行期 401 刷新直接用副本，避免每次续期都触发指纹弹窗。
 */
let refreshCache: string | null = null
/**
 * 改动说明（指纹登录）：本次会话是否已尝试过指纹解锁。
 * 用户取消指纹后置位，后续自动刷新不再反复弹窗，只允许登录页手动重试。
 */
let biometricPrompted = false

/** 读取内存中的 access token */
export function getToken(): string | null {
  return accessToken
}

/**
 * 是否本机仍持有可用于续期的 refresh 凭证（内存副本）。
 * 改动说明（2026-12-15）：init 恢复/刷新失败后据此区分「凭证已失效被清理」与「临时故障凭证仍在」，
 * 前者在小程序端回退静默登录，后者保持未登录等待下次启动恢复。
 */
export function hasRefreshCredential(): boolean {
  return !!refreshCache || !!accessToken
}

/** 重置指纹尝试标记（登录/退出/手动重试时调用） */
export function resetBiometricPrompt(): void {
  biometricPrompted = false
}

/**
 * 写入令牌：access 进内存，refresh 落盘。
 * 改动说明（指纹登录）：开启指纹后 refresh token 只写系统安全存储并删除明文副本；
 * 安全存储不可用时降级写明文，保证登录态不因存储能力差异丢失。
 */
export async function setTokens(access: string, refresh?: string): Promise<void> {
  // 改动说明：原写 memoryToken（不存在的变量，实际创建了幽灵全局），真正的 accessToken
  // 恒为 null → 所有请求不带 Authorization → 401→刷新→重放仍 401 的死循环。
  // 收藏/资料/登录态保持全部失效的总根因，改回 accessToken
  accessToken = access
  if (!refresh) return
  refreshCache = refresh
  // 改动说明（2026-12-16 半残状态修复）：写入前核实标记、门闩、令牌三者一致。
  // 历史残局（标记开但门闩已被旧版 clearTokens 删掉）或写入失败时关闭指纹开关并降级明文，
  // 避免标记继续悬空、每次冷启动都走进读不到凭证的指纹分支；健康设备仍写安全存储并删明文。
  if (await biometric.isSwitchOn()) {
    if (await biometric.hasLatch()) {
      if (await biometric.saveProtected(refresh)) {
        await removeItem(REFRESH_KEY)
        return
      }
    }
    await biometric.setEnabled(false)
    await biometric.clearProtected()
  }
  await setItem(REFRESH_KEY, refresh)
}

/**
 * 清除令牌：内存 access/refresh 置空 + 删除明文与安全存储中的令牌条目。
 * 改动说明（2026-12-16 半残状态修复）：不再删除门闩（clearProtected），令牌过期/合并吊销后
 * 开关标记与门闩保持完整，下次登录 setTokens 能继续写入受保护令牌；只有主动退出登录
 * 才在 stores/auth.ts 的 logoutLocal 里调用 clearProtected + setEnabled(false) 彻底清理。
 */
export async function clearTokens(): Promise<void> {
  accessToken = null
  refreshCache = null
  biometricPrompted = false
  await removeItem(REFRESH_KEY)
  await biometric.clearToken()
}

/**
 * 读取持久化的 refresh token。
 * 读取顺序：内存副本 → 安全存储（开启指纹时，会弹指纹）→ 明文存储。
 * 指纹取消后本次会话不再自动弹窗，返回 null 由调用方走未登录流程。
 */
export async function getRefreshToken(): Promise<string | null> {
  if (refreshCache) return refreshCache
  if (await biometric.isEnabled()) {
    if (biometricPrompted) return null
    biometricPrompted = true
    const protectedToken = await biometric.readProtected()
    if (protectedToken) {
      refreshCache = protectedToken
      return protectedToken
    }
    return null
  }
  const raw = await getItem(REFRESH_KEY)
  refreshCache = raw
  return raw
}

/**
 * 开启指纹登录的存储迁移：
 * 先把当前 refresh token 写入安全存储，再用一次系统校验确认用户能通过指纹，
 * 全部成功后删除明文副本并置开关；任一步失败则回滚，保持原状。
 */
export async function enableBiometricStorage(): Promise<boolean> {
  const refresh = refreshCache || (await getItem(REFRESH_KEY))
  if (!refresh) return false
  // 改动说明（2026-12-13）：写入与生物识别校验收口到 biometric.storeProtected。
  // Android 侧写入 AES-GCM 凭证时系统就要求指纹，写入成功即已校验，避免再弹第二次；
  // iOS 侧写入不弹框，由 storeProtected 内部补一次读取校验。
  if (!(await biometric.storeProtected(refresh, '开启指纹登录'))) return false
  await biometric.setEnabled(true)
  refreshCache = refresh
  await removeItem(REFRESH_KEY)
  biometricPrompted = false
  return true
}

/**
 * 关闭指纹登录：把凭证迁回明文存储并清除安全存储。
 * refresh 内存副本为空时（极少见）仅清除安全存储，用户下次需重新登录。
 */
export async function disableBiometricStorage(): Promise<void> {
  const refresh = refreshCache
  if (refresh) {
    await setItem(REFRESH_KEY, refresh)
  }
  await biometric.setEnabled(false)
  await biometric.clearProtected()
  biometricPrompted = false
}

/**
 * 统一 API 错误对象。
 * 携带 BFF 返回的 code / HTTP 状态，登录注册页据此展示具体失败原因（而非一律"网络错误"）。
 */
export class ApiError extends Error {
  code?: string
  statusCode?: number
  /** 改动说明：附带完整错误响应体，供调用方读取 code 之外的结构化字段（如认领冲突的 existingMerchantId/existingName） */
  data?: ApiErrorBody
  constructor(message: string, code?: string, statusCode?: number, data?: ApiErrorBody) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.statusCode = statusCode
    this.data = data
  }
}

/** 认证类端点：不参与 401→刷新→重放，避免登录失败被刷新逻辑吞掉/递归 */
const AUTH_PATHS: string[] = [
  API.LOGIN, API.REFRESH,
  API.LOGIN_SMS, API.SEND_CODE, API.LOGOUT
]
function isAuthPath(url: string): boolean {
  return AUTH_PATHS.some((p) => url.indexOf(p) === 0)
}

/**
 * 刷新结果三态。
 * - ok：已换到新令牌，调用方可重放请求
 * - expired：refresh token 真失效（过期/换设备/被吊销），必须清态重新登录
 * - transient：临时故障（网络异常、超时、服务端 5xx/429，如 BFF 或 Identity 正在重启），
 *   登录态仍然有效，不能清令牌
 */
type RefreshResult = 'ok' | 'expired' | 'transient'

/** 刷新 single-flight：并发 401 只真正刷新一次，其余复用同一 Promise */
let refreshPromise: Promise<RefreshResult> | null = null

/** 实际刷新动作：用持久 refresh + device_id 换新的 access/refresh */
async function doRefreshToken(): Promise<RefreshResult> {
  const refresh = await getRefreshToken()
  // 没有持久 refresh token 说明本就未登录，按失效处理（不产生任何提示）
  if (!refresh) return 'expired'
  const deviceId = await getDeviceId()
  try {
    const res = await Taro.request({
      url: `${getBaseUrl()}${API.REFRESH}`,
      method: 'POST',
      data: { refreshToken: refresh, deviceId },
      header: { 'Content-Type': 'application/json' },
      timeout: 10000
    })
    if (res.statusCode >= 200 && res.statusCode < 300) {
      const body = res.data as BffAuthBody
      // 改动说明：BFF /auth/refresh 返回扁平 {accessToken,...}，直接读，不再取 body.data（旧写法恒判失败）
      if (body && body.accessToken) {
        await setTokens(body.accessToken, body.refreshToken)
        return 'ok'
      }
      // 2xx 却无令牌属协议异常，按临时故障处理，宁可让用户重试也不误踢下线
      return 'transient'
    }
    // 改动说明（本次）：只有 4xx（429 除外）才是 refresh token 真失效；
    //   5xx 与 429 是服务端暂时不可用（Pod 重启、限流），保留登录态等恢复后重试。
    //   旧实现把一切非 2xx 都当失效，服务抖动一次就把用户踢下线。
    if (res.statusCode >= 400 && res.statusCode < 500 && res.statusCode !== 429) return 'expired'
    return 'transient'
  } catch {
    // 改动说明（本次）：网络异常/超时代表"连不上"，不代表"登录失效"，返回临时故障而非清态
    return 'transient'
  }
}

/** 取得 single-flight 的刷新 Promise */
function refreshOnce(): Promise<RefreshResult> {
  if (!refreshPromise) {
    refreshPromise = doRefreshToken().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

/**
 * 取当前 access token；内存为空（冷启动/过期）则先用 refresh 换一次。
 * 改动说明：uploadFile 等旁路请求不走 request() 的 401→刷新→重放拦截，
 * 需要显式确保 token 可用（头像上传用）。
 */
export async function ensureAccessToken(): Promise<string | null> {
  const tk = getToken()
  if (tk) return tk
  const result = await refreshOnce()
  // 改动说明（本次）：仅 'ok' 才算拿到令牌；'transient' 不清令牌（登录态保留），调用方按未取到处理
  return result === 'ok' ? getToken() : null
}

/** 通用请求方法 */
export async function request<T = any>(  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
    data?: any
    header?: Record<string, string>
    auth?: boolean
  } = {}
): Promise<T> {
  const { method = 'GET', data, header = {}, auth = true } = options
  const baseUrl = getBaseUrl()

  const buildHeader = (tok: string | null): any => {
    const h: any = { 'Content-Type': 'application/json', ...header }
    if (auth && tok) h['Authorization'] = `Bearer ${tok}`
    // 修复 B5：注入当前商户上下文头，BFF/API 据此判定操作哪个商户（一人多商户切换）
    if (auth) {
      const mid = getCurrentMerchantId()
      if (mid) h['X-Merchant-Id'] = mid
    }
    return h
  }
  // 改动说明：Taro RN 的 request 对非 2xx 走 fail 回调（Promise reject，reject 值即响应对象），
  // 与 H5"任何状态码都 resolve"语义不同——导致 401→刷新→重放分支在 RN 上永远不执行，
  // 冷启动登录态无法自愈。此处把 reject 的响应对象归一化回 res 形状，双端行为对齐
  const send = async (): Promise<any> => {
    try {
      return await Taro.request({
        url: `${baseUrl}${url}`,
        method,
        data,
        header: buildHeader(accessToken),
        timeout: 15000
      })
    } catch (e: any) {
      if (e && typeof e.statusCode === 'number') return e
      throw e
    }
  }

  // 改动说明（v1.7.51）：access token 只存内存，冷启动/热重载后内存为空而持久化 refresh token 仍在，
  //   此时若直接发送，首批请求必因缺 Authorization 被 BFF 判为未登录返回 401（控制台留红字），
  //   再由下方 401 分支刷新后重放。改为发送前先确保令牌可用（ensureAccessToken 内部单飞，
  //   并发请求只触发一次刷新），让首发即带令牌，消除无谓的 401 往返。
  if (auth && !accessToken) await ensureAccessToken()

  let res = await send()

  // 认证端点：成功直接返回，失败透出 BFF 的 code/message（不触发刷新）
  if (isAuthPath(url)) {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      const b = res.data as any
      return ((b && (b.data ?? b)) ?? b) as T
    }
    const eb = (res.data || {}) as ApiErrorBody
    throw new ApiError(eb.message || `HTTP ${res.statusCode}`, eb.code, res.statusCode, eb)
  }

  // 业务端点 401：尝试刷新一次并重放；失效才清态，临时故障保留登录态
  if (res.statusCode === 401) {
    // 改动说明（2026-12-15 合并账号）：被吸收空号的旧令牌在 API 侧返回 401 + ACCOUNT_MERGED，
    //   刷新必然失效不可自愈，直接清本地凭证并抛出专用错误码，避免拖到刷新分支后留下空壳登录态
    const errBody = (res.data || {}) as ApiErrorBody
    if (errBody.code === 'ACCOUNT_MERGED') {
      await clearTokens()
      throw new ApiError(errBody.message || '账号已合并，请重新登录', 'ACCOUNT_MERGED', 401, errBody)
    }
    const result = await refreshOnce()
    if (result === 'ok') {
      res = await send()
    } else if (result === 'expired') {
      await clearTokens()
      throw new ApiError('登录已过期，请重新登录', 'UNAUTHORIZED', 401)
    } else {
      // 改动说明（本次）：服务端临时不可用（BFF/Identity 重启、网络抖动）时不登出用户，
      //   仅提示稍后重试，避免一次崩溃风暴把全端用户踢下线
      throw new ApiError('网络不稳定，请稍后重试', 'NETWORK_ERROR', 0)
    }
  }

  if (res.statusCode >= 200 && res.statusCode < 300) {
    const b = res.data as any
    return ((b && (b.data ?? b)) ?? b) as T
  }

  const eb = (res.data || {}) as ApiErrorBody
  if (res.statusCode === 429) {
    throw new ApiError(eb.message || '操作过于频繁，请稍后再试', 'RATE_LIMITED', 429, eb)
  }
  // 改动说明（2026-12-12 主业务门控）：后端要求绑定手机号时统一弹窗引导，
  //   不必每个业务页面各写一遍；绑定完成后用户重试原操作即可
  if (eb.code === 'PHONE_REQUIRED' || /绑定手机号/.test(eb.message || '')) {
    void promptBindPhone(eb.message)
  }
  throw new ApiError(eb.message || `HTTP ${res.statusCode}`, eb.code, res.statusCode, eb)
}

/** 防重复弹窗标记：并发请求同时命中门控时只弹一次 */
let phonePrompting = false

/**
 * 引导用户绑定手机号（主业务门控）。
 * 用户点「去绑定」跳绑定页；点「稍后」仅关闭，不阻断页面。
 */
async function promptBindPhone(message?: string): Promise<void> {
  if (phonePrompting) return
  phonePrompting = true
  try {
    const res = await Taro.showModal({
      title: '需要绑定手机号',
      content: message || '该操作需要先绑定手机号',
      confirmText: '去绑定',
      cancelText: '稍后'
    })
    if (res.confirm) {
      void Taro.navigateTo({ url: '/pages/my/phone' })
    }
  } finally {
    phonePrompting = false
  }
}
