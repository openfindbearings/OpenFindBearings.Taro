import { create } from 'zustand'
import {
  request, setTokens, clearTokens, getRefreshToken, getToken, hasRefreshCredential,
  enableBiometricStorage, disableBiometricStorage, resetBiometricPrompt
} from '../services/request'
import * as biometric from '../services/biometric'
import { getSocialCode, getSocialPlatforms } from '../services/social'
import type { SocialProvider } from '../services/social/types'
import { getDeviceId } from '../utils/device'
import { setItem } from '../utils/storage'
import { API } from '../services/config'
import { syncPendingPrivacyConsent } from '../services/privacy'
import { useMerchantStore } from './merchant'

/** 用户信息（对齐 BFF /mobile/profile 返回） */
export interface UserInfo {
  id: string
  userName: string
  phoneNumber?: string
  nickname?: string
  /** 头像绝对 URL（BFF profile 聚合返回；个人信息页保存后 fetchProfile 刷新即联动） */
  avatar?: string
  role?: string
  /** 账号默认商户（v1.4.28 账号级偏好；fetchProfile 后同步给商户 store，缺失则回落本地缓存） */
  defaultMerchantId?: string | null
  /**
   * 我的页快捷卡片（v1.9.0）：null/undefined 表示从未设置（前端用默认 7 个），
   * 空数组表示用户主动清空（我的页只显示「全部功能」）
   */
  myGridKeys?: string[] | null
  // 改动说明：移除 merchantId —— 后端已废弃 User.MerchantId 单值列；当前商户上下文用
  //   merchantContext / useMerchantStore.currentMerchantId（成员表多商户模型）
}

/** 认证状态与动作 */
interface AuthState {
  isLoggedIn: boolean
  user: UserInfo | null
  loading: boolean
  /** 手机号 + 密码登录 */
  login: (phone: string, password: string) => Promise<void>
  /**
   * 发送短信验证码（60 秒频控由服务端兜底）。
   * 改动说明（短信登录上线）：注册页下线、全面走"验证码登录即注册"，此动作为主登录链路供码。
   * 改动说明（验证码改密）：type 区分用途（login 默认；改密发码传 reset_password），隔离验证码用途。
   */
  sendCode: (phone: string, type?: string) => Promise<void>
  /**
   * 手机号 + 验证码登录（登录即注册：未注册手机号由 Identity sms grant 自动建号）。
   * 改动说明（短信登录上线）：新增，替代原 register 动作。
   */
  loginSms: (phone: string, code: string) => Promise<void>
  /**
   * 第三方登录（微信/抖音小程序静默登录）。
   * 改动说明（2026-12-12）：Identity 对未绑定的 openid 直接静默建号并签发令牌，
   * 不再有 bind_required 中间态；失败（未配置、换取失败）直接抛错由页面提示。
   */
  loginWithSocial: (provider: SocialProvider) => Promise<void>
  /**
   * 绑定或更换手机号（2026-12-12）。
   * mode=bind：当前无手机号，验证新号即绑定；
   * mode=change：已有手机号，旧号 + 新号双验证，旧号丢失可用第三方身份替代。
   */
  bindPhone: (payload: BindPhonePayload) => Promise<void>
  /** 退出登录 */
  logout: () => Promise<void>
  /**
   * 仅清理本地登录态（不调服务端吊销）。
   * 用于「指纹门禁验不过、要改用验证码登录」的补救出口：此时凭证被生物识别保护，
   * 读不出来也就无法吊销，只能清本地后回登录页重新登录。
   */
  logoutLocal: () => Promise<void>
  /** 拉取并持久化用户信息，返回是否成功拿到 profile */
  fetchProfile: () => Promise<boolean>
  /** 启动初始化：有持久 refresh token 时先拉 profile，成功才置登录态 */
  init: () => Promise<void>
  /** 指纹登录是否已开启（开关标记） */
  biometricEnabled: boolean
  /** 本机是否支持指纹/人脸 */
  biometricSupported: boolean
  /**
   * 冷启动门禁锁定态（2026-12-14 真机修复）：
   * 开启指纹且本机存有凭证时，init 先置 true 让全屏遮罩就绪；指纹通过后置 false。
   * 用户取消指纹后保持 true —— 「门禁没过」不能等同于「退出登录」，凭证仍在安全存储里。
   */
  locked: boolean
  /**
   * 冷启动门禁验证：弹一次系统指纹框并读回 refresh token。
   * 成功返回 true 并立即在后台恢复 profile（不等待网络），取消/失败返回 false，遮罩保持。
   * 锁定态的关闭由 AppLockGate 在展示「验证通过」后调用 completeUnlock 完成。
   */
  retryBiometricUnlock: () => Promise<boolean>
  /** 关闭冷启动门禁锁定态（由 AppLockGate 在验证通过后调用） */
  completeUnlock: () => void
  /** 读取本机指纹能力与开关状态，供设置页与登录页展示 */
  loadBiometricState: () => Promise<void>
  /** 开启指纹登录：落凭证 + 系统校验 + 删除明文副本，返回是否成功 */
  enableBiometric: () => Promise<boolean>
  /** 关闭指纹登录：凭证迁回明文存储并清除安全存储 */
  disableBiometric: () => Promise<void>
}

/** 把 profile 关键展示字段落盘，供"我的"页同步读取 */
async function persistProfileFields(p: UserInfo) {
  await setItem('user_nickname', p.nickname || p.userName || '')
  await setItem('user_phone', p.phoneNumber || '')
}

/**
 * 绑定/更换手机号请求载荷（2026-12-12）。
 * bind 模式用 phone + code；change 模式用 oldPhone + oldCode + newPhone + newCode；
 * 旧号丢失时改传 verifyProvider + verifyCode（已绑定的第三方身份替代旧号验证）。
 */
export interface BindPhonePayload {
  mode: 'bind' | 'change'
  phone?: string
  code?: string
  oldPhone?: string
  oldCode?: string
  newPhone?: string
  newCode?: string
  verifyProvider?: string
  verifyCode?: string
}

export const useAuthStore = create<AuthState>((set, get) => ({
  isLoggedIn: false,
  user: null,
  loading: false,
  biometricEnabled: false,
  biometricSupported: false,
  locked: false,

  login: async (phone: string, password: string) => {
    set({ loading: true })
    try {
      const deviceId = await getDeviceId()
      // 改动说明：登录请求字段对齐 BFF LoginRequest{Username,Password,DeviceId}，
      // 旧实现发的是 {phone,password} 且缺 deviceId，BFF 绑定校验拿不到设备。
      const res = await request<{ accessToken: string; refreshToken: string }>(
        API.LOGIN,
        { method: 'POST', data: { username: phone, password, deviceId }, auth: false }
      )
      await setTokens(res.accessToken, res.refreshToken)
      // 记住本次登录手机号，下次打开登录页自动回填（登录过的设备一步直达）
      await setItem('last_login_phone', phone)
      // 改动说明（2026-12-15 首开空壳登录态修复）：profile 拉取失败不再置已登录
      if (!(await get().fetchProfile())) throw new Error('获取用户信息失败，请稍后重试')
      // 改动说明（指纹登录）：新登录视为全新会话，允许下次冷启动重新尝试指纹
      resetBiometricPrompt()
      set({ isLoggedIn: true, loading: false, locked: false })
      // 登录成功后补记挂起的隐私同意（未登录时点过同意、登录后才同步服务端）
      void syncPendingPrivacyConsent()
      // 登录后拉取入驻状态（非阻塞，商户页/TabBar 读取）
      void useMerchantStore.getState().fetchApplications()
    } catch (err) {
      set({ loading: false })
      throw err
    }
  },

  sendCode: async (phone: string, type?: string) => {
    // 只发码不改登录态（页面自行管理倒计时与 loading），失败抛出交页面提示
    // 改动说明（验证码改密）：带 type 区分用途，缺省不传由 BFF/Identity 回落 login
    await request(API.SEND_CODE, { method: 'POST', data: { phone, ...(type ? { type } : {}) }, auth: false })
  },

  loginSms: async (phone: string, code: string) => {
    set({ loading: true })
    try {
      const deviceId = await getDeviceId()
      // 登录即注册：BFF login-sms = Identity sms grant，未注册手机号自动建号后返回令牌
      const res = await request<{ accessToken: string; refreshToken: string }>(
        API.LOGIN_SMS,
        { method: 'POST', data: { phone, code, deviceId }, auth: false }
      )
      await setTokens(res.accessToken, res.refreshToken)
      await setItem('last_login_phone', phone)
      // 改动说明（2026-12-15 首开空壳登录态修复）：profile 拉取失败不再置已登录
      if (!(await get().fetchProfile())) throw new Error('获取用户信息失败，请稍后重试')
      // 改动说明（指纹登录）：新登录视为全新会话，允许下次冷启动重新尝试指纹
      resetBiometricPrompt()
      set({ isLoggedIn: true, loading: false, locked: false })
      // 登录成功后补记挂起的隐私同意（未登录时点过同意、登录后才同步服务端）
      void syncPendingPrivacyConsent()
      void useMerchantStore.getState().fetchApplications()
    } catch (err) {
      set({ loading: false })
      throw err
    }
  },

  loginWithSocial: async (provider: SocialProvider) => {
    set({ loading: true })
    try {
      const code = await getSocialCode(provider)
      if (!code) throw new Error('未获取到平台登录凭证')

      const deviceId = await getDeviceId()
      const res = await request<{ accessToken: string; refreshToken: string }>(
        API.LOGIN_SOCIAL,
        { method: 'POST', data: { provider, code, deviceId }, auth: false }
      )
      await setTokens(res.accessToken, res.refreshToken)
      // 改动说明（2026-12-15 首开空壳登录态修复）：静默登录同样以 profile 拉取成功为登录完成标志
      if (!(await get().fetchProfile())) throw new Error('获取用户信息失败，请稍后重试')
      // 新登录视为全新会话，允许下次冷启动重新尝试指纹
      resetBiometricPrompt()
      set({ isLoggedIn: true, loading: false, locked: false })
      void syncPendingPrivacyConsent()
      void useMerchantStore.getState().fetchApplications()
    } catch (err) {
      set({ loading: false })
      throw err
    }
  },

  /** 绑定或更换手机号：成功后刷新登录态（换绑会吊销刷新令牌，需重新取 token） */
  bindPhone: async (payload: BindPhonePayload) => {
    await request(API.BIND_PHONE, { method: 'POST', data: payload })
    // 改动说明（2026-12-12）：手机号是 token claim 的一部分，换绑后旧 token 仍带旧号，
    // 会被业务中间件回填到 User.Mobile。Identity 已吊销该账号刷新令牌，
    // 这里清空本地凭证并重新初始化：小程序端自动静默重登拿新 token，App/H5 回到未登录态。
    await clearTokens()
    set({ isLoggedIn: false, user: null })
    await get().init()
  },

  /** 登出：先尽力吊销服务端刷新令牌（失败不阻断），再清本地凭证 */
  logout: async () => {
    const refresh = await getRefreshToken()
    if (refresh) {
      try {
        await request(API.LOGOUT, { method: 'POST', data: { refreshToken: refresh }, auth: false })
      } catch { /* 忽略：本地仍清除 */ }
    }
    await get().logoutLocal()
  },

  /** 仅清理本地登录态：凭证、档案缓存与商户状态；门禁补救出口复用此路径 */
  logoutLocal: async () => {
    await clearTokens()
    await setItem('user_nickname', '')
    await setItem('user_phone', '')
    useMerchantStore.getState().reset()
    // 改动说明（2026-12-16 半残状态修复）：clearTokens 现在只清令牌保留门闩，
    // 主动退出必须在此彻底清理——无论 store 标记是否健康（历史残局 store 可能为 false），
    // 都清掉残余门闩并关闭开关，避免留下「标记开但门闩在/不在」的不一致状态。
    await biometric.clearProtected()
    await biometric.setEnabled(false)
    // 改动说明（2026-12-14 冷启动门禁）：主动退出/改验证码登录时一并解除锁定态
    set({ isLoggedIn: false, user: null, locked: false, biometricEnabled: false })
  },

  /**
   * 拉取并持久化用户信息。
   * 返回值：true 表示已拿到并写入 profile；false 表示失败（网络/服务端/登录失效）。
   * 改动说明（2026-12-15 首开空壳登录态修复）：原实现吞掉全部异常且无返回值，
   *   init/登录动作无法分辨成败，失败时仍置 isLoggedIn=true 留下「已登录用户」空壳态；
   *   登录失效类错误（UNAUTHORIZED / ACCOUNT_MERGED，令牌已被 request 层清除）顺带复位登录态。
   */
  fetchProfile: async () => {
    try {
      const profile = await request<UserInfo>(API.PROFILE)
      if (profile) {
        set({ user: profile })
        await persistProfileFields(profile)
        // 改动说明（v1.4.28）：默认商户以服务端为准，拉到 profile 后同步给商户 store
        await useMerchantStore.getState().setDefaultFromServer(profile.defaultMerchantId ?? null)
        return true
      }
      return false
    } catch (err: any) {
      if (err?.code === 'UNAUTHORIZED' || err?.code === 'ACCOUNT_MERGED') {
        set({ isLoggedIn: false, user: null })
      }
      return false
    }
  },

  init: async () => {
    // 改动说明（指纹登录）：先加载能力与开关，供设置页与登录后询问判断本机状态
    await get().loadBiometricState()
    // 改动说明（2026-12-16 冷启动解锁交接门禁组件）：开启指纹且本机确有凭证时只置锁定态，
    // 不再在 init 里直接弹指纹并等待 /mobile/profile —— 系统指纹框关闭后遮罩要等网络返回才消失。
    // 指纹验证、状态文案与后台资料恢复统一交给 AppLockGate 驱动。
    const gated = get().biometricEnabled && (await biometric.hasCredential())
    if (gated) {
      set({ locked: true })
      return
    }
    // access 仅内存，冷启动为空；以持久 refresh 是否存在判定登录态。
    const refresh = await getRefreshToken()
    if (!refresh && !getToken()) {
      // 改动说明（2026-12-12 小程序静默登录）：小程序取消登录页，冷启动无凭证时直接走平台登录；
      // App/H5 的 getSocialPlatforms 返回空数组，行为不变（仍停留在登录页）
      const platforms = getSocialPlatforms()
      if (platforms.length > 0) {
        try {
          await get().loginWithSocial(platforms[0].provider)
        } catch {
          // 静默登录失败保留未登录态，由页面提示重试
        }
      }
      return
    }
    // 改动说明（2026-12-15 首开空壳登录态修复）：先拉 profile 成功才置已登录；
    //   原实现在 fetchProfile 之前就 set isLoggedIn=true 且吞掉失败，首启 profile 失败后
    //   整场停在「已登录用户 + 资料全空」，只能关掉重开恢复（重开后走静默登录）。
    const profileOk = await get().fetchProfile()
    if (profileOk) {
      set({ isLoggedIn: true, locked: false })
      void useMerchantStore.getState().fetchApplications()
      return
    }
    set({ isLoggedIn: false, user: null, locked: false })
    // 凭证已失效并被 request 层清理时，小程序端回退平台静默登录（与重开小程序同路径）
    if (!hasRefreshCredential()) {
      const fallbackPlatforms = getSocialPlatforms()
      if (fallbackPlatforms.length > 0) {
        try {
          await get().loginWithSocial(fallbackPlatforms[0].provider)
        } catch {
          // 静默登录失败保留未登录态，由页面提示重试
        }
      }
    }
  },

  /**
   * 冷启动门禁验证：弹指纹并读回凭证。
   * 改动说明（2026-12-16）：验证通过后立即返回，不再等待 /mobile/profile 再解锁；
   * profile 转入后台恢复，成功才置 isLoggedIn（保留不出现空壳已登录态的口径），
   * 失败保持未登录且不重新上锁。遮罩由 AppLockGate 在展示「验证通过」后关闭。
   */
  retryBiometricUnlock: async () => {
    // 每次手动重试前重置标记，保证能够再次弹出系统指纹框
    resetBiometricPrompt()
    const refresh = await getRefreshToken()
    if (!refresh) {
      // 取消或验证失败：保持锁定，由遮罩提示点击指纹图标重试
      return false
    }
    void (async () => {
      const profileOk = await get().fetchProfile()
      if (profileOk) {
        set({ isLoggedIn: true })
        void useMerchantStore.getState().fetchApplications()
      } else {
        set({ isLoggedIn: false, user: null })
      }
    })()
    return true
  },

  /** 关闭冷启动门禁锁定态（由 AppLockGate 在验证通过提示后调用） */
  completeUnlock: () => {
    set({ locked: false })
  },

  /** 读取本机指纹能力与开关状态 */
  loadBiometricState: async () => {
    // 改动说明（2026-12-16 半残状态修复）：isEnabled 现要求「标记开 + 门闩与令牌都在」，
    // 半残设备设置页会如实显示指纹关闭，而不是看起来开着却永远验不过。
    const [supported, enabled] = await Promise.all([biometric.isSupported(), biometric.isEnabled()])
    set({ biometricSupported: supported, biometricEnabled: enabled })
  },

  /** 开启指纹登录：由 request 层完成凭证迁移与系统校验 */
  enableBiometric: async () => {
    const ok = await enableBiometricStorage()
    set({ biometricEnabled: ok })
    await get().loadBiometricState()
    return ok
  },

  /** 关闭指纹登录：凭证迁回明文存储并清安全存储 */
  disableBiometric: async () => {
    await disableBiometricStorage()
    set({ biometricEnabled: false })
    await get().loadBiometricState()
  }
}))