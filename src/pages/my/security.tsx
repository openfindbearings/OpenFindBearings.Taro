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
import { getSocialPlatforms } from '../../services/social'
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
  const socialPlatforms = getSocialPlatforms()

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

        {/* 第三方账号：当前平台登录即绑定，其他平台预留 */}
        <Text className='section-title' style={{ ...fs(15), color: t.textTertiary }}>第三方账号</Text>
        <View className='list-group' style={{ backgroundColor: t.bgCard }}>
          {socialPlatforms.map((p) => (
            <View className='list-item' style={{ borderBottomColor: t.border }} key={p.provider}>
              <View className='list-left'>
                <View className='list-icon' style={{ backgroundColor: p.provider === 'wechat-mini' ? '#07C160' : '#161823' }}>
                  <Icon name='message-circle' size={18} color='#FFFFFF' />
                </View>
                <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>{p.label.replace('一键登录', '')}</Text>
              </View>
              <View className='list-right'>
                <Text className='list-value' style={{ ...fs(13), color: t.textTertiary }}>
                  {isPlatformBound(p.provider) ? '已绑定' : '未绑定'}
                </Text>
              </View>
            </View>
          ))}
          <View className='list-item' style={{ borderBottomColor: t.border }}>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: '#94A3B8' }}>
                <Icon name='message-circle' size={18} color='#FFFFFF' />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>抖音</Text>
            </View>
            <View className='list-right'>
              <Text className='list-badge' style={{ ...fs(13), color: t.textTertiary, backgroundColor: t.bgInput }}>即将上线</Text>
            </View>
          </View>
          <View className='list-item'>
            <View className='list-left'>
              <View className='list-icon' style={{ backgroundColor: '#94A3B8' }}>
                <Icon name='message-circle' size={18} color='#FFFFFF' />
              </View>
              <Text className='list-label' style={{ ...fs(15), color: t.textPrimary }}>支付宝</Text>
            </View>
            <View className='list-right'>
              <Text className='list-badge' style={{ ...fs(13), color: t.textTertiary, backgroundColor: t.bgInput }}>即将上线</Text>
            </View>
          </View>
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