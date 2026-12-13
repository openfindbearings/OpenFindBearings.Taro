// 账号与安全（2026-12-12）：集中管理登录凭据——手机号、密码、第三方账号、指纹。
// 手机号是主业务门控依据，不允许解绑只允许更换；第三方账号可绑定/解绑但前提是已有手机号。
import { useEffect, useState } from 'react'
import { View, Text, Switch } from '@tarojs/components'
import Taro from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { API } from '../../services/config'
import { request } from '../../services/request'
import { getSocialPlatforms, getSocialCode } from '../../services/social'
import type { SocialProvider } from '../../services/social/types'
import './settings.scss'

definePageConfig({ disableScroll: true })

/** Identity 返回的已绑定第三方身份 */
interface BoundLogin {
  provider: string
  displayName: string
}

/** 小程序平台键到 UserLogins.LoginProvider 的映射 */
const PROVIDER_KEY_MAP: Record<string, string> = {
  'wechat-mini': 'wechatminiprogram',
  'douyin-mini': 'douyinminiprogram',
  'alipay-mini': 'alipay'
}

/** 第三方账号区固定三行：微信/抖音可绑定，支付宝后端未接入 provider 仅占位 */
const SOCIAL_ROWS: Array<{
  label: string
  iconColor: string
  socialProvider: SocialProvider | null
}> = [
  { label: '微信', iconColor: '#07C160', socialProvider: 'wechat-mini' },
  { label: '抖音', iconColor: '#161823', socialProvider: 'douyin-mini' },
  { label: '支付宝', iconColor: '#1677FF', socialProvider: null }
]

/** 展示的手机号脱敏：E.164 取后 11 位再打码，形如 138****8000 */
function formatPhone(phone?: string): string {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '')
  const local = digits.length > 11 ? digits.slice(-11) : digits
  return local.length === 11 ? `${local.slice(0, 3)}****${local.slice(7)}` : phone
}

export default function SecurityPage() {
  const t = useTheme()
  const fs = useFs()
  const user = useAuthStore((s) => s.user)
  const biometricEnabled = useAuthStore((s) => s.biometricEnabled)
  const biometricSupported = useAuthStore((s) => s.biometricSupported)
  const enableBiometric = useAuthStore((s) => s.enableBiometric)
  const disableBiometric = useAuthStore((s) => s.disableBiometric)
  const [logins, setLogins] = useState<BoundLogin[]>([])
  /** 当前端支持的社交平台（微信小程序仅微信，抖音小程序仅抖音，RN/H5/App 为空） */
  const supportedProviders = getSocialPlatforms().map((p) => p.provider)
  /** 正在绑定的平台，防重复点击 */
  const [binding, setBinding] = useState<SocialProvider | null>(null)

  useEffect(() => {
    void useAuthStore.getState().loadBiometricState()
    void loadLogins()
  }, [])

  /** 查询已绑定的第三方账号，失败按未绑定展示 */
  const loadLogins = async () => {
    try {
      const res = await request<{ items: BoundLogin[] }>(API.MY_LOGINS)
      setLogins(res?.items ?? [])
    } catch {
      setLogins([])
    }
  }

  /** 当前平台是否已绑定：登录即绑定，因此当前小程序平台恒为已绑定 */
  const isPlatformBound = (socialProvider: string): boolean => {
    const loginKey = PROVIDER_KEY_MAP[socialProvider]
    return !!loginKey && logins.some((l) => l.provider.toLowerCase() === loginKey)
  }

  /**
   * 手动绑定小程序身份（2026-12-13）：登录成功时已有一次静默绑定，
   * 此入口用于静默绑定失败的补救——取平台 code 交 BFF 转发 Identity 写入 UserLogins。
   */
  const handleBindSocial = async (provider: SocialProvider) => {
    if (binding) return
    setBinding(provider)
    try {
      const code = await getSocialCode(provider)
      if (!code) {
        Taro.showToast({ title: '获取微信授权失败，请重试', icon: 'none' })
        return
      }
      await request(API.BIND_SOCIAL, { method: 'POST', data: { provider, code } })
      Taro.showToast({ title: '绑定成功', icon: 'success' })
      await loadLogins()
    } catch (err) {
      Taro.showToast({ title: (err as { message?: string })?.message || '绑定失败，请稍后重试', icon: 'none' })
    } finally {
      setBinding(null)
    }
  }

  /** 指纹开关切换 */
  const handleBiometricToggle = async (next: boolean) => {
    if (next) {
      const ok = await enableBiometric()
      Taro.showToast({ title: ok ? '已开启指纹登录' : '开启失败，请重试', icon: ok ? 'success' : 'none' })
    } else {
      await disableBiometric()
      Taro.showToast({ title: '已关闭指纹登录', icon: 'success' })
    }
  }

  const phoneText = user?.phoneNumber ? formatPhone(user.phoneNumber) : '未绑定'

  return (
    <PageLayout nav={<NavBar title='账号与安全' showBack onBack={() => Taro.navigateBack()} />}>
      <View className='settings-page' style={{ backgroundColor: t.bgPage }}>
        {/* 手机号：主业务门控依据，只允许更换不允许解绑 */}
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>登录凭据</Text>
        <View className='list-group' style={{ backgroundColor: t.bgCard }}>
          <View
            className='list-item'
            style={{ borderBottomColor: t.border }}
            onClick={() => Taro.navigateTo({ url: '/pages/my/phone' })}
          >
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: t.primary }}>
                <Icon name='phone' size={18} color={t.primaryText} />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>手机号</Text>
            </View>
            <View className='list-right'>
              <Text className='list-value' style={{ ...fs(13), color: user?.phoneNumber ? t.textTertiary : t.danger }}>
                {phoneText}
              </Text>
              <Icon name='chevron-right' size={16} color={t.textTertiary} />
            </View>
          </View>
          <View
            className='list-item'
            onClick={() => Taro.navigateTo({ url: '/pages/my/change-password' })}
          >
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: '#3B82F6' }}>
                <Icon name='lock' size={18} color='#FFFFFF' />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>密码</Text>
            </View>
            <View className='list-right'>
              <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>修改</Text>
              <Icon name='chevron-right' size={16} color={t.textTertiary} />
            </View>
          </View>
        </View>

        {/* 第三方账号（2026-12-13）：三行并列展示渠道全貌；微信/抖音取真实绑定状态，
            当前端支持对应小程序时未绑定可手动补绑，不支持的端置灰或标即将上线 */}
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>第三方账号</Text>
        <View className='list-group' style={{ backgroundColor: t.bgCard }}>
          {SOCIAL_ROWS.map((row) => {
            const socialProvider = row.socialProvider
            const platformIcon = (
              <View className='list-left'>
                <View className='list-icon' style={{ backgroundColor: row.iconColor }}>
                  <Icon name='message-circle' size={18} color='#FFFFFF' />
                </View>
                <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>{row.label}</Text>
              </View>
            )
            // 支付宝：后端未接入 provider，恒为待开通
            if (!socialProvider) {
              return (
                <View className='list-item' key={row.label}>
                  {platformIcon}
                  <View className='list-right'>
                    <Text className='list-badge' style={{ ...fs(13), color: t.textTertiary, backgroundColor: t.bgInput }}>即将上线</Text>
                  </View>
                </View>
              )
            }
            const bound = isPlatformBound(socialProvider)
            const supported = supportedProviders.includes(socialProvider)
            return (
              <View className='list-item' style={{ borderBottomColor: t.border }} key={row.label}>
                {platformIcon}
                <View className='list-right'>
                  {bound ? (
                    <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>已绑定</Text>
                  ) : supported ? (
                    <Text
                      className='list-value'
                      style={{ ...fs(13), color: t.primary }}
                      onClick={() => void handleBindSocial(socialProvider)}
                    >
                      {binding === socialProvider ? '绑定中…' : '去绑定'}
                    </Text>
                  ) : socialProvider === 'douyin-mini' ? (
                    <Text className='list-badge' style={{ ...fs(13), color: t.textTertiary, backgroundColor: t.bgInput }}>即将上线</Text>
                  ) : (
                    <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>未绑定</Text>
                  )}
                </View>
              </View>
            )
          })}
        </View>

        {/* 指纹：仅本机支持时展示（小程序端天然不支持） */}
        {biometricSupported && (
          <>
            <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>本机安全</Text>
            <View className='list-group' style={{ backgroundColor: t.bgCard }}>
              <View className='list-item'>
                <View className='list-left'>
                  <View className='list-icon' style={{ backgroundColor: '#8B5CF6' }}>
                    <Icon name='fingerprint' size={18} color='#FFFFFF' />
                  </View>
                  <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>指纹登录</Text>
                </View>
                <View className='list-right'>
                  <Switch checked={biometricEnabled} onChange={(e) => void handleBiometricToggle(e.detail.value)} color={t.primary} />
                </View>
              </View>
            </View>
          </>
        )}
      </View>
    </PageLayout>
  )
}