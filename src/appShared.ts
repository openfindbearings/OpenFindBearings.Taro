// 应用启动共享引导逻辑（app.tsx 与 app.rn.tsx 两个入口共用）
// 改动说明：RN 端 Metro 解析 ./app 时命中 app.rn.tsx（平台后缀优先），导致只加在
// app.tsx 里的登录态恢复/隐私弹窗/主题字体初始化在 RN 上从未执行（冷启动丢登录的根因）。
// 启动逻辑收敛到本文件，两个入口统一调用，杜绝再次漂移。
import Taro from '@tarojs/taro'
import { getItem, setItem } from './utils/storage'
import { showPrivacyDialog } from './components/PrivacyDialog'
import { consentPrivacy, syncPendingPrivacyConsent } from './services/privacy'
import { getCachedSiteConfig } from './services/config-api'
import { initFontSize } from './stores/fontSize'
import { initTheme } from './stores/theme'
import { initThemeColor } from './hooks/useThemeColor'
import { useAuthStore } from './stores/auth'
import { useNotificationStore } from './stores/notification'
import { checkUpdateOnLaunch } from './services/update'
import { applySiteConfigOnLaunch } from './services/config-api'

// 预读商家入驻状态存入 globalData，供 CustomTabBar 首次渲染时同步读取
// 修复商家 tab 冷启动时图标从普通样式跳变为大圆 logo 的闪烁问题
export function preloadMerchantState() {
  Promise.all([
    getItem('merchant_approved'),
    getItem('merchant_logo'),
    getItem('merchant_name')
  ]).then(([approved, logo, name]) => {
    const app = Taro.getApp() as any
    if (app) {
      app.globalData = app.globalData || {}
      // 严格字符串比较（getItem 恒返回 string|null），避免 "false" 字符串被 !! 判为 true
      app.globalData.merchantApproved = approved === 'true'
      app.globalData.merchantLogo = logo || null
      app.globalData.merchantName = name || '商家'
    }
  }).catch(() => { /* 读取失败时 CustomTabBar 自行兜底，默认未入驻 */ })
}

// 首启/政策更新隐私弹窗（合规：PIPL 要求收集个人信息前取得用户同意，且同意可举证）
// 本地记录已同意版本；登录后同步服务端留痕（/api/me/privacy-consent），未登录时挂起待登录补记。
// 说明：本期为软门槛——未同意仍可匿名浏览查询，仅登录/入驻等有个人信息场景在各自页再行勾选。
const PRIVACY_CONSENT_VERSION_KEY = 'privacy_consent_version'
const PRIVACY_CONSENT_LEGACY_KEY = 'privacy_consent'
const PRIVACY_PENDING_KEY = 'privacy_consent_pending'

/** 弹出隐私弹窗；同意后写本地版本并同步服务端（未登录则挂起，登录后补记） */
function promptPrivacyConsent(targetVersion: string) {
  showPrivacyDialog().then((agree) => {
    if (!agree) return
    void setItem(PRIVACY_CONSENT_VERSION_KEY, targetVersion)
    void setItem(PRIVACY_CONSENT_LEGACY_KEY, 'true')
    if (useAuthStore.getState().isLoggedIn) {
      consentPrivacy(targetVersion).catch(() => {
        // 留痕失败不阻断使用，下次启动或登录会再次补记
      })
    } else {
      void setItem(PRIVACY_PENDING_KEY, 'true')
    }
  })
}

/** 启动时检查隐私版本：与本地已同意版本不一致则弹窗（配置未拉到时按首次使用处理） */
export function showPrivacyConsentOnce() {
  Promise.all([getItem(PRIVACY_CONSENT_VERSION_KEY), getItem(PRIVACY_CONSENT_LEGACY_KEY)])
    .then(([version, legacy]) => {
      const target = getCachedSiteConfig()?.privacyPolicyVersion || '1.0.0'
      // 旧版只存布尔标记，按 1.0.0 视作已同意，避免老用户重复弹窗
      const localVersion = version || (legacy === 'true' ? '1.0.0' : null)
      if (localVersion === target) return
      promptPrivacyConsent(target)
    })
    .catch(() => {
      // 读取失败忽略
    })
}

/** bootDone 防止两个入口路径（didMount 双触发等）重复执行引导 */
let bootDone = false

/**
 * 应用启动引导（一次性）：预读商家状态、隐私弹窗、主题/字体初始化、恢复登录态。
 * init 以持久 refresh_token 为准恢复 isLoggedIn 并补拉 profile。
 */
export function bootOnce() {
  if (bootDone) return
  bootDone = true
  preloadMerchantState()
  initFontSize()
  initTheme()
  initThemeColor()
  void useAuthStore.getState().init().then(() => {
    // 登录态恢复后补记挂起的隐私同意（未登录时点过同意、登录后才同步服务端）
    syncPendingPrivacyConsent()
  })
  // 改动说明（v1.7.13）：未读消息 60s 轮询（App 启动起一次；fetchUnread 内部未登录自动跳过，
  //   未读数增加时经音效/震动提醒，设置页可关）
  useNotificationStore.getState().startPolling()
  // 改动说明：拉站点配置应用媒体源 base（换域名/切对象存储免发版），失败回落编译期默认，不阻塞启动；
  // 隐私弹窗在配置到达后检查版本（政策版本变更时重新征得同意）
  void applySiteConfigOnLaunch().then(() => showPrivacyConsentOnce())
  // 改动说明：版本更新启动静默检查（每日节流、隐私门槛在服务内部处理），延迟错开首帧渲染，
  // 不 await、不影响启动链路
  setTimeout(() => {
    void checkUpdateOnLaunch()
  }, 1500)
}
