// 设置页（详情页）— v1.7.0 度量重构，纯 RN 基准
// 改动说明（本轮设置页折腾）：
//   1. 开关控件由自绘 View(.toggle) 改用 Taro 标准 <Switch>（RN 映射原生 Switch，
//      修复自绘 thumb 定位在 RN 下显示异常的老问题）；
//   2. "个人信息"入口从设置页移除，改由"我的"页头像进入（见 my/index.tsx）；
//   3. "注销账户""退出登录"按登录态条件渲染：未登录隐藏，登录才显示；
//   4. "首页模式"默认普通；点击"简洁"未登录时弹"请先登录"（复用我的页门槛逻辑），
//      点击"普通"始终允许；
//   5. 深色模式入口保留但 RN 本轮锁定浅色，点击仅提示不生效；主题色功能下阶段接入。
import { useState } from 'react'
import Icon from '../../components/Icon'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { getObject, setObject } from '../../utils/storage'
import { showConfirmDialog } from '../../components/ConfirmDialog'
// 改动说明：toggleVibrate 移除后 IS_RN 不再使用，删除导入避免未引用告警
import Switch from '../../components/Switch'
import { useFontSizeStore } from '../../stores/fontSize'
import { useThemeStore, type ThemeMode } from '../../stores/theme'
import { useThemeColorStore } from '../../hooks/useThemeColor'
import { THEME_PRESETS } from '../../styles/themes'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'

import { isAutoUpdateEnabled, setAutoUpdateEnabled } from '../../services/update'
import { deactivateAccount } from '../../services/user'
import { getAppPreferences, saveAppPreferences } from '../../services/user'
import { vibrateTap } from '../../utils/haptics'
import { getAppVersion } from '../../utils/version'
// 改动说明（v1.7.24 客服电话接线）：热线号码从硬编码占位改为站点配置 Site.CustomerService
// （Admin 系统配置填号即时生效，不发版）；优先读启动缓存，缓存缺失时兜底拉一次
import { getCachedSiteConfig, getSiteConfig } from '../../services/config-api'
// 改动说明（扩展点）：首页模式的「智能」选项由 src/ext/pro 提供（开源版占位返回空数组）
import { PRO_HOME_MODES } from '../../ext/pro'
import './settings.scss'

const SETTINGS_KEY = 'app_settings'

/** 首页模式：普通 / 简洁 / 智能 */
type HomeMode = 'normal' | 'simple' | 'smart'

interface AppSettings {
  /** 首页模式（主字段） */
  homeMode: HomeMode
  /** 旧字段：简洁模式布尔，保留做兼容写入（homeMode==='simple' 时为 true） */
  simpleHome: boolean
  pushEnabled: boolean
  adEnabled: boolean
  // 改动说明（v1.7.13）：音效开关真实生效（新消息轮询提醒），恢复为正式字段
  soundEnabled: boolean
  vibrateEnabled: boolean
}

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 内部统一提供
definePageConfig({ disableScroll: true })

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings>({
    homeMode: 'normal',
    simpleHome: false,
    pushEnabled: true,
    adEnabled: false,
    soundEnabled: true,
    vibrateEnabled: true
  })
  // 登录态：控制"注销账户/退出登录"显隐，以及"简洁首页模式"的登录门槛
  // 改动说明：由本地 useState + useDidShow 读 storage，改为订阅 auth store（唯一事实源）——
  // 登录成功返回、登出、冷启动 init 恢复均即时响应，不再依赖页面显示时序与 storage 读取
  // 自动更新开关（v1.7.6，留在设置页；关于页仅手动检查）
  const [autoUpdate, setAutoUpdate] = useState(true)
  // 客服热线（站点配置 Site.CustomerService，Admin 填号即时生效；空=未配置）
  const [hotline, setHotline] = useState(getCachedSiteConfig()?.customerService || '')
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  // 改动说明（2026-12-12 账号与安全）：设置页顶部展示当前账号，需读用户资料
  const currentUser = useAuthStore((s) => s.user)
  // 改动说明：未登录时首页模式一律显示"普通"（与首页 effectiveMode 降级一致），
  // 登录态变化即时响应；已存的个性化模式在登录后恢复显示
  const displayHomeMode: HomeMode = isLoggedIn ? settings.homeMode : 'normal'
  // 字号：全局 store 为唯一来源（实时生效），不再走 app_settings
  const fontSize = useFontSizeStore((s) => s.size)
  const setFontSize = useFontSizeStore((s) => s.setSize)
  // 主题色板（全站色随模式×预设）+ 全局字号缩放
  const t = useTheme()
  const fs = useFs()
  // 主题模式（浅/深/跟随系统）
  const mode = useThemeStore((s) => s.mode)
  const setMode = useThemeStore((s) => s.setMode)
  // 主题色选择：当前 key + setter
  const themeKey = useThemeColorStore((s) => s.key)
  const setThemeKey = useThemeColorStore((s) => s.setKey)

  useDidShow(() => {
    // 改动说明（指纹登录）：每次进入设置页刷新本机指纹能力与开关状态
    void useAuthStore.getState().loadBiometricState()
    getObject<AppSettings>(SETTINGS_KEY).then((saved) => {
      if (saved) {
        // 迁移：优先 homeMode；无则由旧 simpleHome 推导
        const homeMode: HomeMode = saved.homeMode ?? (saved.simpleHome ? 'simple' : 'normal')
        setSettings({ ...saved, homeMode })
      }
    }).catch(() => { /* 默认值 */ })
    // v1.7.6：启动自动检查开关（设备级本地设置）
    // v1.0.0 应用偏好进库：已登录时以服务端为准合并首页模式与推送订阅（跨设备一致）
    if (isLoggedIn) {
      getAppPreferences().then((r) => {
        if (!r) return
        const patch: Partial<AppSettings> = {}
        if (r.homeMode === 'normal' || r.homeMode === 'simple' || r.homeMode === 'smart') patch.homeMode = r.homeMode
        if (typeof r.pushEnabled === 'boolean') patch.pushEnabled = r.pushEnabled
        if (Object.keys(patch).length === 0) return
        const next = { ...settings, ...patch }
        setObject(SETTINGS_KEY, next)
        setSettings(next)
      }).catch(() => { /* 拉取失败保留本地设置 */ })
    }
    isAutoUpdateEnabled().then(setAutoUpdate).catch(() => { /* 默认开 */ })
    // 改动说明（v1.7.24）：启动缓存没拉到客服号时进页兜底再拉一次（Admin 配置即时生效路径）
    if (!hotline) {
      getSiteConfig().then((c) => setHotline(c?.customerService || '')).catch(() => { /* 保持空 */ })
    }
  })

  // 保存设置（纯存储，无 DOM 操作——RN 无 document）
  const save = (updates: Partial<AppSettings>) => {
    const next = { ...settings, ...updates }
    setObject(SETTINGS_KEY, next)
    setSettings(next)
    // v1.0.0 应用偏好进库：登录态下把首页模式/推送订阅同步到服务端（失败保留本地）
    if (isLoggedIn && ('homeMode' in updates || 'pushEnabled' in updates)) {
      void saveAppPreferences({
        homeMode: 'homeMode' in updates ? String(updates.homeMode) : undefined,
        pushEnabled: 'pushEnabled' in updates ? updates.pushEnabled : undefined
      }).catch(() => { /* 同步失败不阻断本地保存 */ })
    }
  }

  // 深色模式三选：浅色 / 深色 / 跟随系统，选后全站 useTheme 即时切换（方案①深色尊重主题色）
  const MODE_LABELS = ['浅色', '深色', '跟随系统']
  const handleThemeClick = () => {
    Taro.showActionSheet({ itemList: MODE_LABELS })
      .then((res) => {
        const modes: ThemeMode[] = ['light', 'dark', 'system']
        const m = modes[res.tapIndex]
        if (m) {
          setMode(m)
          Taro.showToast({ title: `已切换${MODE_LABELS[res.tapIndex]}`, icon: 'success' })
        }
      })
      .catch(() => { /* 用户取消 */ })
  }

  // 改动说明：首页模式整组上登录门槛——未登录只能保持"普通"（原仅简洁受限，
  // 智能反而可设，与"个性化设置属登录用户"的语义矛盾）。写 homeMode（主）+ simpleHome（旧字段兼容）
  const handleHomeMode = (mode: HomeMode) => {
    if (mode !== 'normal' && !isLoggedIn) {
      showConfirmDialog({ title: '提示', content: '首页模式需登录后设置', confirmText: '去登录' }).then((ok) => {
        if (ok) Taro.navigateTo({ url: '/pages/auth/login' })
      })
      return
    }
    save({ homeMode: mode, simpleHome: mode === 'simple' })
  }

  // 主题色选择：登录门槛（与简洁首页模式一致），选后即时生效（useTheme 全站响应）
  const handleThemeColor = () => {
    if (!isLoggedIn) {
      showConfirmDialog({ title: '提示', content: '主题色需登录后使用', confirmText: '去登录' }).then((ok) => {
        if (ok) Taro.navigateTo({ url: '/pages/auth/login' })
      })
      return
    }
    Taro.showActionSheet({ itemList: THEME_PRESETS.map((p) => p.name) })
      .then((res) => {
        const preset = THEME_PRESETS[res.tapIndex]
        if (preset) {
          setThemeKey(preset.key)
          Taro.showToast({ title: `已切换为${preset.name}`, icon: 'success' })
        }
      })
      .catch(() => { /* 用户取消 */ })
  }

  // 字体大小三档：写入全局 store，实时生效（各页 Text 通过 useFs 读取缩放）
  const handleFontSize = (s: 'small' | 'medium' | 'large') => {
    setFontSize(s)
  }

  /**
   * 指纹登录开关已移至「账号与安全」页（2026-12-12），设置页只保留入口，不再内嵌开关。
   */

  /** 展示用手机号脱敏：E.164 取后 11 位再打码，形如 138****8000 */
  const formatPhone = (phone?: string): string => {
    if (!phone) return ''
    const digits = phone.replace(/\D/g, '')
    const local = digits.length > 11 ? digits.slice(-11) : digits
    return local.length === 11 ? `${local.slice(0, 3)}****${local.slice(7)}` : phone
  }

  const handleLogout = () => {
    showConfirmDialog({ title: '退出登录', content: '确定要退出当前账号吗？', confirmColor: '#EF4444' }).then((ok) => {
      if (ok) {
        // 改动说明：统一走 auth store 的 logout（先吊销服务端刷新令牌，再清本地 access/refresh 与展示信息），
        // 设备身份 device_id 与隐私同意保留，不整体 clearStorage。
        ;(async () => {
          // store 的 logout 内部已置 isLoggedIn:false，页面订阅自动响应，无需本地状态
          await useAuthStore.getState().logout()
          Taro.reLaunch({ url: '/pages/home/index' })
        })()
      }
    })
  }

  // 注销账户（v1.7.12）：真注销——先调服务端（守卫+关系清理+Identity 禁用吊销），
  // 成功后再清本地登录态。原实现仅 clearStorage 属"假注销"（服务端账号完好），文案与行为不符。
  // 唯一管理员商户被拦截时，服务端 message（含商户名与转让指引）弹窗原样呈现
  const handleDeleteAccount = () => {
    showConfirmDialog({
      title: '注销账户',
      content: '注销后账号将无法登录，收藏/关注/消息等个人数据将被清除；30 天冷静期内可联系客服撤销，期满数据匿名化不可恢复。若仍是某商户唯一管理员，需先在信息维护页关闭店铺或转让管理员。',
      confirmText: '确认注销',
      confirmColor: '#EF4444'
    }).then(async (ok) => {
      if (!ok) return
      try {
        const r = await deactivateAccount()
        if (r?.success) {
          // 服务端已禁用账号并吊销全部令牌；本地清登录态并回首页
          await useAuthStore.getState().logout()
          Taro.showToast({ title: '账户已注销', icon: 'success' })
          setTimeout(() => Taro.reLaunch({ url: '/pages/home/index' }), 1500)
        } else {
          showConfirmDialog({
            title: '无法注销',
            content: r?.message || '注销失败，请稍后重试',
            confirmText: '知道了',
            showCancel: false
          })
        }
      } catch (e: any) {
        showConfirmDialog({
          title: '无法注销',
          content: e?.message || '注销失败，请稍后重试',
          confirmText: '知道了',
          showCancel: false
        })
      }
    })
  }

  // 改动说明（v1.7.24 客服电话接线）：原硬编码 400-xxx-xxxx 占位改读站点配置；
  // 未配置时不发起拨号，提示管理员尚未设置
  const callHotline = () => {
    if (!hotline) {
      Taro.showToast({ title: '暂未设置客服电话', icon: 'none' })
      return
    }
    showConfirmDialog({ title: '服务热线', content: `拨打 ${hotline}？` }).then((ok) => {
      if (ok) Taro.makePhoneCall({ phoneNumber: hotline }).catch(() => {})
    })
  }

  // 改动说明：震动改为停用态后，原 toggleVibrate（含 RN 震动反馈）不再被引用，已移除

  return (
    <PageLayout nav={<NavBar title="设置" showBack />}>

      {/* 账号卡片（2026-12-12）：设置页顶部展示当前账号，点击进入个人信息 */}
      {isLoggedIn && (
        <View className='section'>
          <View
            className='list'
            style={{ backgroundColor: t.bgCard }}
            onClick={() => Taro.navigateTo({ url: '/pages/my/profile-edit' })}
          >
            <View className='list-item list-item-last'>
              <View className='list-left'>
                <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                  <Icon name="user" size={20} color={t.primary} />
                </View>
                <View>
                  <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>
                    {currentUser?.nickname || currentUser?.userName || '已登录用户'}
                  </Text>
                  <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 2 }}>
                    {currentUser?.phoneNumber ? formatPhone(currentUser.phoneNumber) : '未绑定手机号'}
                  </Text>
                </View>
              </View>
              <Icon name="chevron-right" size={16} color={t.textTertiary} />
            </View>
          </View>
        </View>
      )}

      {/* 账号与安全（2026-12-12）：手机号/密码/第三方账号/指纹统一收进子页，设置页只留入口
          改动说明（2026-12-13）：本组上移到「外观」之前，账号相关项紧随顶部账号卡片，符合主流设置页层级 */}
      {isLoggedIn && (
      <View className='section'>
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>账号安全</Text>
        <View className='list' style={{ backgroundColor: t.bgCard }}>
          <View
            className='list-item list-item-last'
            onClick={() => Taro.navigateTo({ url: '/pages/my/security' })}
          >
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="shield" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>账号与安全</Text>
            </View>
            <View className='list-right'>
              <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>
                {currentUser?.phoneNumber ? '已绑定手机号' : '未绑定手机号'}
              </Text>
              <Icon name="chevron-right" size={16} color={t.textTertiary} />
            </View>
          </View>
        </View>
      </View>
      )}

      {/* 外观：首页模式 / 深色模式 / 字体大小（首页模式与深色模式按需求换序） */}
      <View className='section'>
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>外观</Text>
        <View className='list' style={{ backgroundColor: t.bgCard }}>
          {/* 首页模式：普通（顶部搜索栏）/简洁（搜索框+快捷按钮居中）。简洁需登录 */}
          <View className='list-item' style={{ borderBottomColor: t.border }}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="layout_grid" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>首页模式</Text>
            </View>
            <View className='list-right'>
              <View className='font-size-picker'>
                {(
                  [
                    { key: 'normal', label: '普通' },
                    { key: 'simple', label: '简洁' },
                    ...PRO_HOME_MODES
                  ] as const
                ).map((opt) => (
                  <View
                    key={opt.key}
                    className={displayHomeMode === opt.key ? 'font-btn font-btn-active' : 'font-btn'}
                    style={{ backgroundColor: displayHomeMode === opt.key ? t.primary : t.bgInput }}
                    onClick={() => handleHomeMode(opt.key as HomeMode)}
                  >
                    <Text
                      className={displayHomeMode === opt.key ? 'font-btn-text font-btn-text-active' : 'font-btn-text'}
                      style={{ ...fs(13), color: displayHomeMode === opt.key ? t.textOnPrimary : t.textSecondary }}
                    >
                      {opt.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>

          {/* 主题色：预设色板选择（登录门槛），选后全站主色即时切换 */}
          <View className='list-item' style={{ borderBottomColor: t.border }} onClick={handleThemeColor}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="palette" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>主题色</Text>
            </View>
            <View className='list-right'>
              <View className='theme-dot' style={{ backgroundColor: t.primary }} />
              <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>{THEME_PRESETS.find((p) => p.key === themeKey)?.name}</Text>
              <Icon name="chevron_right" size={18} color={t.textTertiary} />
            </View>
          </View>

          <View className='list-item' style={{ borderBottomColor: t.border }} onClick={handleThemeClick}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="moon" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>深色模式</Text>
            </View>
            <View className='list-right'>
              <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>{mode === 'light' ? '浅色' : mode === 'dark' ? '深色' : '跟随系统'}</Text>
              <Icon name="chevron_right" size={18} color={t.textTertiary} />
            </View>
          </View>

          <View className='list-item list-item-last'>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Text className='list-icon-letter' style={{ ...fs(15), color: t.primaryText }}>A</Text>
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>字体大小</Text>
            </View>
            <View className='list-right'>
              <View className='font-size-picker'>
                {(['small', 'medium', 'large'] as const).map((s) => (
                  <View
                    key={s}
                    className={fontSize === s ? 'font-btn font-btn-active' : 'font-btn'}
                    style={{ backgroundColor: fontSize === s ? t.primary : t.bgInput }}
                    onClick={() => handleFontSize(s)}
                  >
                    <Text
                      className={fontSize === s ? 'font-btn-text font-btn-text-active' : 'font-btn-text'}
                      style={{ ...fs(13), color: fontSize === s ? t.textOnPrimary : t.textSecondary }}
                    >
                      {s === 'small' ? '小' : s === 'medium' ? '中' : '大'}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        </View>
      </View>

      {/* 消息：底层推送/广告能力未接入，开关先保留并标注"暂未上线" */}
      <View className='section'>
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>消息</Text>
        <View className='list' style={{ backgroundColor: t.bgCard }}>
          {/* v1.6.0 通知设置：用户自勾选接收渠道（站内信恒开；短信/微信/邮件可勾） */}
          <View className='list-item' style={{ borderBottomColor: t.border }} onClick={() => Taro.navigateTo({ url: '/pages/my/notification-settings' })}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="mail" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>通知方式</Text>
            </View>
            <Icon name="chevron_right" size={18} color={t.textTertiary} />
          </View>
          <View className='list-item' style={{ borderBottomColor: t.border }}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="bell" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>消息推送</Text>
              <Text className='list-badge' style={{ ...fs(13), color: t.textTertiary, backgroundColor: t.bgInput }}>暂未上线</Text>
            </View>
            {/* 改动说明：底层推送未接入，开关做真停用态且恒显示关闭（与广告设置一致，避免"停用却开着"的矛盾观感） */}
            <Switch
              checked={false}
              disabled
              onChange={(v) => save({ pushEnabled: v })}
            />
          </View>
          <View className='list-item' style={{ borderBottomColor: t.border }}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="megaphone" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>广告设置</Text>
              <Text className='list-badge' style={{ ...fs(13), color: t.textTertiary, backgroundColor: t.bgInput }}>暂未上线</Text>
            </View>
            <Switch
              checked={settings.adEnabled}
              disabled
              onChange={(v) => save({ adEnabled: v })}
            />
          </View>
          {/* 改动说明（v1.7.18）：音效/震动从"通用"组挪入"消息"组——二者本质是新消息提醒的
              声音/触感通道（v1.7.13 轮询提醒接入后成型），语义归位；开关真实生效逻辑不变 */}
          <View className='list-item' style={{ borderBottomColor: t.border }}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="volume_2" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>音效</Text>
            </View>
            <Switch checked={settings.soundEnabled} onChange={(v) => save({ soundEnabled: v })} />
          </View>
          <View className='list-item list-item-last'>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="vibrate" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>震动</Text>
            </View>
            <Switch checked={settings.vibrateEnabled} onChange={(v) => { save({ vibrateEnabled: v }); if (v) void vibrateTap() }} />
          </View>
        </View>
      </View>

      {/* 隐私：点击进入通用文档页（合规全文见 src/content/legal.ts）。按需求与通用换序，隐私在前 */}
      <View className='section'>
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>隐私</Text>
        <View className='list' style={{ backgroundColor: t.bgCard }}>
          {[
            { icon: 'shield', label: '隐私管理', type: 'privacy-manage' },
            { icon: 'file_text', label: '隐私政策', type: 'privacy-policy' },
            { icon: 'user', label: '个人信息收集清单', type: 'info-collection' },
            { icon: 'users', label: '第三方信息共享清单', type: 'third-party-share' }
          ].map((item) => (
            <View
              key={item.label}
              className='list-item'
              style={{ borderBottomColor: t.border }}
              onClick={() => Taro.navigateTo({ url: `/pages/common/doc?type=${item.type}` })}
            >
              <View className='list-left'>
                <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                  <Icon name={item.icon} size={20} color={t.primary} />
                </View>
                <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>{item.label}</Text>
              </View>
              <Icon name="chevron_right" size={18} color={t.textTertiary} />
            </View>
          ))}
          {/* 改动说明（v1.7.19）：权限管理从独立"权限"组合并进隐私组（授权管理属隐私语义） */}
          <View className='list-item list-item-last' onClick={() => Taro.navigateTo({ url: '/pages/my/permissions' })}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="key_round" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>权限管理</Text>
            </View>
            <Icon name="chevron_right" size={18} color={t.textTertiary} />
          </View>
        </View>
      </View>

      {/* 帮助（v1.7.19 重组）：服务热线 + 关于二级页入口。
          改动说明：原"权限"组并入隐私组；原"关于"组（自动更新/版本更新/备案）
          整体升级为"关于"二级页（软件信息集中），设置页只留入口 */}
      <View className='section'>
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>帮助</Text>
        <View className='list' style={{ backgroundColor: t.bgCard }}>
          {/* 自动更新开关（v1.7.6）：关闭后开屏不再静默检查；手动检查在关于页，不受此开关影响 */}
          <View className='list-item' style={{ borderBottomColor: t.border }}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="refresh-cw" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>自动更新</Text>
            </View>
            <Switch
              checked={autoUpdate}
              onChange={(v) => { setAutoUpdate(v); void setAutoUpdateEnabled(v) }}
            />
          </View>
          {/* 意见反馈（v1.7.58）：提交建议/问题/举报并查看回复，置"帮助"组首项 */}
          <View className='list-item' style={{ borderBottomColor: t.border }} onClick={() => Taro.navigateTo({ url: '/pages/my/feedback' })}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="message-circle" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>意见反馈</Text>
            </View>
            <Icon name="chevron_right" size={18} color={t.textTertiary} />
          </View>
          <View className='list-item' style={{ borderBottomColor: t.border }} onClick={callHotline}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="phone" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>服务热线</Text>
            </View>
            <View className='list-right'>
              <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>{hotline || '暂未设置'}</Text>
              <Icon name="chevron_right" size={18} color={t.textTertiary} />
            </View>
          </View>
          <View className='list-item list-item-last' onClick={() => Taro.navigateTo({ url: '/pages/my/about' })}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="info" size={20} color={t.primary} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>关于</Text>
            </View>
            <View className='list-right'>
              <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>v{getAppVersion()}</Text>
              <Icon name="chevron_right" size={18} color={t.textTertiary} />
            </View>
          </View>
        </View>
      </View>

      {/* 其他：注销账户仅登录后可见（v1.7.19：服务热线挪"帮助"组；退出登录按钮在下方） */}
      {isLoggedIn && (
      <View className='section'>
        <View className='list' style={{ backgroundColor: t.bgCard }}>
          <View className='list-item list-item-last' onClick={handleDeleteAccount}>
              <View className='list-left'>
                <View className='list-icon list-icon-danger' style={{ backgroundColor: t.danger + '22' }}>
                  <Icon name="trash" size={20} color={t.danger} />
                </View>
                <Text className='list-label list-label-danger' style={{ ...fs(15), color: t.danger }}>注销账户</Text>
              </View>
              <Icon name="chevron_right" size={18} color={t.textTertiary} />
            </View>
        </View>
      </View>
      )}

      {/* 退出登录：仅登录后可见。改动说明（v1.7.12）：由红字列表项改主题色全宽按钮——
          与"注销账户"（红字危险项）拉开视觉层级，防误点，对齐主流设置页退出按钮惯例 */}
      {isLoggedIn && (
        <View className='section'>
          <View className='logout-btn' style={{ backgroundColor: t.primary }} onClick={handleLogout}>
            <Text style={{ ...fs(16), color: '#FFFFFF', fontWeight: '600' }}>退出登录</Text>
          </View>
        </View>
      )}

      <Text className='footer' style={{ ...fs(13), color: t.textTertiary }}>
        登录即表示同意
        <Text className='link' style={{ color: t.primaryText }} onClick={() => Taro.navigateTo({ url: '/pages/common/doc?type=user-agreement' })}>《用户协议》</Text>
        和
        <Text className='link' style={{ color: t.primaryText }} onClick={() => Taro.navigateTo({ url: '/pages/common/doc?type=privacy-policy' })}>《隐私政策》</Text>
      </Text>
    </PageLayout>
  )
}
