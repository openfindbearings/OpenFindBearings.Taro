import { create } from 'zustand'
import {
  request, setTokens, clearTokens, getRefreshToken, getToken,
  unlockWithBiometric as unlockBiometricRequest,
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
  /** 拉取并持久化用户信息 */
  fetchProfile: () => Promise<void>
  /** 启动初始化：有持久 refresh token 即视为登录态，再补拉 profile */
  init: () => Promise<void>
  /** 指纹登录是否已开启（开关标记） */
  biometricEnabled: boolean
  /** 本机是否支持指纹/人脸 */
  biometricSupported: boolean
  /** 读取本机指纹能力与开关状态，供设置页与登录页展示 */
  loadBiometricState: () => Promise<void>
  /** 开启指纹登录：落凭证 + 系统校验 + 删除明文副本，返回是否成功 */
  enableBiometric: () => Promise<boolean>
  /** 关闭指纹登录：凭证迁回明文存储并清除安全存储 */
  disableBiometric: () => Promise<void>
  /** 登录页指纹解锁：成功恢复登录态 */
  unlockWithBiometric: () => Promise<boolean>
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
      await get().fetchProfile()
      // 改动说明（指纹登录）：新登录视为全新会话，允许下次冷启动重新尝试指纹
      resetBiometricPrompt()
      set({ isLoggedIn: true, loading: false })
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
      await get().fetchProfile()
      // 改动说明（指纹登录）：新登录视为全新会话，允许下次冷启动重新尝试指纹
      resetBiometricPrompt()
      set({ isLoggedIn: true, loading: false })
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
      await get().fetchProfile()
      // 新登录视为全新会话，允许下次冷启动重新尝试指纹
      resetBiometricPrompt()
      set({ isLoggedIn: true, loading: false })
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
    await clearTokens()
    await setItem('user_nickname', '')
    await setItem('user_phone', '')
    useMerchantStore.getState().reset()
    set({ isLoggedIn: false, user: null })
  },

  fetchProfile: async () => {
    try {
      const profile = await request<UserInfo>(API.PROFILE)
      if (profile) {
        set({ user: profile })
        await persistProfileFields(profile)
        // 改动说明（v1.4.28）：默认商户以服务端为准，拉到 profile 后同步给商户 store
        await useMerchantStore.getState().setDefaultFromServer(profile.defaultMerchantId ?? null)
      }
    } catch {
      // profile 失败不在此登出（401 已由 request 拦截处理）；保留当前登录态判断
    }
  },

  init: async () => {
    // 改动说明（指纹登录）：先加载能力与开关，供登录页在恢复失败时展示重试入口
    await get().loadBiometricState()
    // access 仅内存，冷启动为空；以持久 refresh 是否存在判定登录态。
    // 开启指纹时，getRefreshToken 会在此触发一次系统指纹校验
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
    set({ isLoggedIn: true })
    await get().fetchProfile()
    void useMerchantStore.getState().fetchApplications()
  },

  /** 读取本机指纹能力与开关状态 */
  loadBiometricState: async () => {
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
  },

  /** 登录页指纹解锁：成功则恢复登录态并补拉资料 */
  unlockWithBiometric: async () => {
    const ok = await unlockBiometricRequest()
    if (ok) {
      set({ isLoggedIn: true })
      await get().fetchProfile()
      void useMerchantStore.getState().fetchApplications()
    }
    return ok
  }
}))