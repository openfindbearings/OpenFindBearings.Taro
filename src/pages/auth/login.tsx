// 登录页（RN 优先：仅 Taro 跨端组件 + Flex + inline 主题色，无 H5 专有 CSS）
// 改动说明（短信登录上线）：注册页下线、全面走"验证码登录即注册"，登录改为三屏流程——
// 屏1 手机号 + 获取验证码（主屏，已登录过的设备回填上次手机号）→ 屏2 输码登录；
// 底部分隔线「其他登录方式」图标行：密码/验证码互切 + 微信/抖音/一键登录。
// 改动说明（2026-12-14）：指纹不在此列——它只解锁本机已存凭证，不是登录方式（解锁交给 AppLockGate）。
import { useEffect, useRef, useState } from 'react'
import { View, Text, Input, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { request } from '../../services/request'
import { API } from '../../services/config'
import { getSocialPlatforms, getSocialCode } from '../../services/social'
import type { SocialProvider } from '../../services/social/types'
import { FALLBACK_LOGIN_CAPABILITIES, getLoginCapabilities, isScenarioAvailable, type LoginCapabilities } from '../../services/loginCapabilities'
import { isChineseMobile } from '../../utils/validate'
import { getItem, setItem } from '../../utils/storage'
import './auth.scss'

/** 三屏步骤：手机号输入 / 验证码输入 / 密码输入 */
type Step = 'phone' | 'code' | 'password'

/** 验证码重发倒计时秒数（服务端另有 60 秒频控兜底） */
const RESEND_SECONDS = 60

/** 是否已询问过开启指纹（存本地，用户拒绝后不再打扰） */
const BIOMETRIC_ASKED_KEY = 'biometric_asked'

export default function LoginPage() {
  const t = useTheme()
  const fs = useFs()
  const [step, setStep] = useState<Step>('phone')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [agree, setAgree] = useState(false)
  const [msg, setMsg] = useState('')
  const [sending, setSending] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [scaffoldMin, setScaffoldMin] = useState(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const { login, loginSms, sendCode, loading, loginWithSocial } = useAuthStore()
  // 改动说明（第三方登录）：小程序端返回当前构建平台，App/H5 返回空；
  // 再叠加 Identity 下发的租户登录能力：必需项（短信/密码/微信小程序）始终支持，可选项配置启用才显示。
  const socialPlatforms = getSocialPlatforms()
  const [loginCaps, setLoginCaps] = useState<LoginCapabilities>(FALLBACK_LOGIN_CAPABILITIES)
  const scenarioOfProvider = (provider: SocialProvider): string => {
    if (provider === 'wechat-mini') return 'wechat-miniprogram'
    if (provider === 'douyin-mini') return 'douyin-miniprogram'
    return 'alipay-miniprogram'
  }
  const availableSocialPlatforms = socialPlatforms.filter((p) => {
    if (!loginCaps.social) return false
    const key = scenarioOfProvider(p.provider)
    // 微信小程序是必需登录方式：只要社交登录开放就保留入口，其余第三方按配置启用显示
    return key === 'wechat-miniprogram' ? true : isScenarioAvailable(loginCaps, key)
  })
  // 改动说明（2026-12-12 小程序无登录页）：各小程序端直接走平台登录，
  // 本页在它们的场景下只作为静默登录失败后的重试入口，不展示手机号/密码表单
  const isMiniProgram = ['weapp', 'tt', 'alipay', 'swan', 'qq', 'jd']
    .includes(process.env.TARO_ENV || '')
  // 改动说明（指纹登录）：登录页需感知本机能力与开关，用于登录成功后询问是否开启指纹
  const biometricEnabled = useAuthStore((s) => s.biometricEnabled)
  const biometricSupported = useAuthStore((s) => s.biometricSupported)
  const enableBiometric = useAuthStore((s) => s.enableBiometric)

  // 进入页面：回填上次登录手机号（登录过的设备一步直达）+ 计算脚手架高度让图标行钉底
  useEffect(() => {
    // 改动说明（指纹登录）：登录页需感知本机能力与开关，登录成功后据此询问是否开启指纹
    void useAuthStore.getState().loadBiometricState()
    getItem('last_login_phone').then((p) => { if (p) setPhone(p) }).catch(() => { /* 无记录 */ })
    let alive = true
    void getLoginCapabilities().then((caps) => {
      if (!alive) return
      setLoginCaps(caps)
      // 若租户关闭短信登录但开放密码登录，默认进入密码屏，避免停留在不可用验证码页
      if (!caps.sms && caps.password) setStep('password')
    })
    // 改动说明：H5 禁用 vh、RN 不支持 vh，统一用数值 minHeight 跨端撑满（同棋盘尺寸做法）
    try {
      const sys = Taro.getSystemInfoSync()
      const navH = (sys.statusBarHeight || 0) + 44
      // 改动说明（v1.9 底部图标行贴边被裁）：脚手架靠 minHeight 把「其他登录方式」图标行钉底，
      // 但 H5/微信小程序的 min-height 是内容盒高度，容器上下 padding（24+32）会额外撑高，
      // 首屏就多出 56px、图标行被挤出可视区（标签被裁）；RN 默认 border-box 不额外撑高，
      // 故仅非 RN 端从 minHeight 中扣掉内边距
      const padVertical = process.env.TARO_ENV === 'rn' ? 0 : 24 + 32
      if (sys.windowHeight && sys.windowHeight > navH) setScaffoldMin(sys.windowHeight - navH - padVertical)
    } catch { /* 取不到就退回自然流 */ }
    return () => {
      alive = false
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [])

  /** 启动 60 秒重发倒计时 */
  const startCountdown = () => {
    setCountdown(RESEND_SECONDS)
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current)
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }

  /** 协议门槛：未勾选拦截一切登录/发码动作 */
  const ensureAgree = () => {
    if (agree) return true
    setMsg('请先阅读并同意《用户协议》和《隐私政策》')
    return false
  }

  /**
   * 登录成功后静默绑定当前小程序身份。
   * 个人主体小程序无法用 getPhoneNumber 取手机号，故采用"先验证码登录、登录成功后自动绑定"闭环；
   * 绑定失败不影响本次登录，下次进入登录页可再绑。
   */
  const bindCurrentSocial = async () => {
    const platform = availableSocialPlatforms[0]
    if (!platform) return
    const socialCode = await getSocialCode(platform.provider)
    if (!socialCode) return
    try {
      await request(API.BIND_SOCIAL, {
        method: 'POST',
        data: { provider: platform.provider, code: socialCode }
      })
    } catch { /* 绑定失败不影响本次登录 */ }
  }

  /** 登录成功统一收口：提示 + 身份绑定 + 指纹询问 + 返回上一页 */
  const onLoginSuccess = (opts?: { skipSocialBind?: boolean }) => {
    if (!opts?.skipSocialBind) void bindCurrentSocial()
    Taro.showToast({ title: '登录成功', icon: 'success' })
    setTimeout(async () => {
      // 改动说明（指纹登录）：设备支持且未开启时主动询问一次，仅问一次避免打扰
      if (biometricSupported && !biometricEnabled) {
        const asked = await getItem(BIOMETRIC_ASKED_KEY)
        if (asked !== '1') {
          await setItem(BIOMETRIC_ASKED_KEY, '1')
          const res = await Taro.showModal({
            title: '开启指纹解锁',
            content: '开启后，打开应用或离开超过 5 分钟回来时需验证指纹',
            confirmText: '开启',
            cancelText: '暂不开启'
          })
          if (res.confirm) {
            const ok = await enableBiometric()
            Taro.showToast({ title: ok ? '已开启指纹解锁' : '开启失败，请重试', icon: ok ? 'success' : 'none' })
          }
        }
      }
      // 改动说明（2026-12-13）：换绑等场景是 reLaunch 进登录页的，栈内仅一页时 navigateBack
      // 会 fail 并抛 unhandled promise rejection，登录成功却停在登录页；栈内有上一页才返回，否则回首页
      if (Taro.getCurrentPages().length > 1) {
        Taro.navigateBack()
      } else {
        Taro.reLaunch({ url: '/pages/home/index' })
      }
    }, 600)
  }

  /**
   * 小程序一键登录：Identity 对未绑定的 openid 直接静默建号并签发令牌，成功即进首页。
   * 改动说明（2026-12-12）：小程序取消登录页，本页仅作为静默登录失败后的重试入口。
   */
  const onLoginBySocial = async (provider: SocialProvider) => {
    if (!ensureAgree()) return
    setMsg('')
    try {
      await loginWithSocial(provider)
      onLoginSuccess({ skipSocialBind: true })
    } catch (err) {
      setMsg((err as { message?: string })?.message || '登录失败，请稍后重试')
    }
  }

  /** 屏1：获取验证码（校验手机号 → 过协议 → 发码 → 进屏2 并起倒计时） */
  const onSendCode = async () => {
    // 改动说明（2026-12-14）：倒计时守卫移到函数内，按钮 onClick 恒绑定（小程序端动态置空会丢事件）
    if (countdown > 0 || sending) return
    setMsg('')
    if (!isChineseMobile(phone)) { setMsg('请输入正确的手机号'); return }
    if (!ensureAgree()) return
    setSending(true)
    try {
      await sendCode(phone)
      setCode('')
      setStep('code')
      startCountdown()
    } catch (e: any) {
      setMsg(e?.message || '验证码发送失败，请稍后再试')
    } finally {
      setSending(false)
    }
  }

  /** 屏2：验证码登录（登录即注册） */
  const onLoginByCode = async () => {
    setMsg('')
    if (!code || code.length < 4) { setMsg('请输入验证码'); return }
    if (!ensureAgree()) return
    try {
      await loginSms(phone, code)
      onLoginSuccess()
    } catch (e: any) {
      setMsg(e?.message || '验证码错误或已过期，请重试')
    }
  }

  /** 屏3：密码登录（老账号 / 已设置过密码的账号） */
  const onLoginByPassword = async () => {
    setMsg('')
    if (!isChineseMobile(phone)) { setMsg('请输入正确的手机号'); return }
    if (!password) { setMsg('请输入密码'); return }
    if (!ensureAgree()) return
    try {
      await login(phone, password)
      onLoginSuccess()
    } catch (e: any) {
      setMsg(e?.message || '登录失败，请重试')
    }
  }

  const isMiniProgramEnv = ['weapp', 'tt', 'alipay', 'swan', 'qq', 'jd']
    .includes(process.env.TARO_ENV || '')

  /** 底部图标占位（短信/密码/社交登录与可选一键登录） */
  const methodItem = (name: string, label: string, bg: string, onClick: () => void) => (
    <View className='auth-method' onClick={onClick}>
      <View className='auth-method-icon' style={{ backgroundColor: bg }}>
        {/* 改动说明：配合圆形图标 52→44 收小，内嵌图标 22→20 */}
        <Icon name={name} size={20} color='#FFFFFF' />
      </View>
      <Text className='auth-method-label' style={{ ...fs(11), color: t.textTertiary }}>{label}</Text>
    </View>
  )

  /** 底部统一区：分隔线 + 其他登录方式图标行
   * 改动说明：密码登录从常驻小字升级为图标行平级入口（与指纹/微信/一键并列），
   * 分隔线语义「其他登录方式」下四种方式一目了然。
   * 改动说明（图标行状态机修复）：第一枚永远指向"另一种"登录方式——
   * 手机号/验证码屏显示「密码登录」进密码屏；密码屏显示「验证码登录」回手机号屏
   * （原密码屏仍挂「密码登录」指向自己属废入口；原上方 auth-switch 小字与图标行重复，删除）。 */
  const bottomArea = (
    <>
      <View className='auth-divider'>
        <View className='auth-divider-line' style={{ backgroundColor: t.border }} />
        <Text className='auth-divider-text' style={{ ...fs(12), color: t.textTertiary }}>其他登录方式</Text>
        <View className='auth-divider-line' style={{ backgroundColor: t.border }} />
      </View>

      <View className='auth-methods'>
        {/* 改动说明：图标圆底配色由三灰一绿改为多色区分（验证码青/密码蓝/指纹紫/微信品牌绿不动/一键橙），
            两种方式互切的第一枚颜色也不同，白色图标不变，深浅主题均安全，避免整行灰调雷同 */}
        {/* 改动说明：短信/密码为必需登录方式，遵循租户登录方式开关；当前屏只展示可切换到的那一项 */}
        {step === 'password'
          ? (loginCaps.sms ? methodItem('shield', '验证码登录', '#14B8A6', () => { setMsg(''); setStep('phone') }) : null)
          : (loginCaps.password ? methodItem('lock', '密码登录', '#3B82F6', () => { setMsg(''); setStep('password') }) : null)}
        {/* 改动说明（第三方登录）：小程序端用微信/抖音一键登录页面主按钮；App/H5 社交平台为空不展示占位 */}
        {availableSocialPlatforms.map((p) => methodItem(
          'message-circle',
          p.label,
          p.provider === 'wechat-mini' ? '#07C160' : '#161823',
          () => onLoginBySocial(p.provider)
        ))}
        {/* 本机号码一键登录是可选配置项：仅租户已启用且当前端支持（非小程序）时显示 */}
        {!isMiniProgramEnv && isScenarioAvailable(loginCaps, 'oneclick-login') &&
          methodItem('smartphone', '一键登录', '#F59E0B', () => {
            if (!ensureAgree()) return
            // 通用配置与入口已就绪；真实运营商号码认证适配器接入后在此发起取号（当前不伪造登录态）
            Taro.showToast({ title: '本机号码一键登录通道待接入', icon: 'none' })
          })}
        {/* 改动说明（2026-12-14 应用门禁）：登录页不再提供指纹入口——指纹不是登录方式，
            只是本机凭证的解锁器。退出登录后凭证已删，此时应老实走验证码/密码/第三方登录；
            开启指纹后的解锁统一由 AppLockGate 在冷启动与后台超时回前台时处理。 */}
      </View>
    </>
  )

  /** 协议勾选行（三屏共用同一勾选状态） */
  const agreeRow = (
    <View className='auth-agree'>
      <View
        className='auth-checkbox'
        style={{ borderColor: agree ? t.primary : t.border, backgroundColor: agree ? t.primary : 'transparent' }}
        onClick={() => setAgree(!agree)}
      >
        {agree ? <Icon name='check' size={12} color='#FFFFFF' /> : null}
      </View>
      <Text style={{ ...fs(12), color: t.textTertiary }}> 已阅读并同意 </Text>
      <Text className='auth-link' style={{ ...fs(12), color: t.primaryText }} onClick={() => Taro.navigateTo({ url: '/pages/common/doc?type=user-agreement' })}>《用户协议》</Text>
      <Text style={{ ...fs(12), color: t.textTertiary }}> 和 </Text>
      <Text className='auth-link' style={{ ...fs(12), color: t.primaryText }} onClick={() => Taro.navigateTo({ url: '/pages/common/doc?type=privacy-policy' })}>《隐私政策》</Text>
    </View>
  )

  /** 手机号输入框（屏1/屏3 共用） */
  const phoneField = (
    <View className='auth-field' style={{ backgroundColor: t.bgInput, borderColor: t.border }}>
      <Icon name='phone' size={18} color={t.textTertiary} />
      <Input
        className='auth-input'
        style={{ ...fs(15), color: t.textPrimary }}
        type='number'
        maxlength={11}
        // 改动说明（2026-12-14）：仅小程序端关闭键盘推整页，避免输入框失焦重排把这次点按判废
        {...(process.env.TARO_ENV === 'weapp' ? { adjustPosition: false } : {})}
        placeholder='点击输入手机号'
        placeholderClass='auth-ph'
        value={phone}
        onInput={(e) => setPhone(e.detail.value)}
      />
    </View>
  )

  /** 主按钮文案与动作随步骤切换；小程序端按租户能力展示可用平台一键登录 */
  const primary = isMiniProgram
    ? {
      text: loading ? '登录中…' : (availableSocialPlatforms[0]?.label ?? '暂无可用登录方式'),
      busy: loading || !availableSocialPlatforms.length,
      act: () => { const p = availableSocialPlatforms[0]; if (p) void onLoginBySocial(p.provider) }
    }
    : step === 'phone'
      ? { text: sending ? '发送中…' : (loginCaps.sms ? '获取验证码' : '暂无可用登录方式'), busy: sending || !loginCaps.sms, act: onSendCode }
      : step === 'code'
        ? { text: loading ? '登录中…' : (loginCaps.sms ? '登录' : '暂无可用登录方式'), busy: loading || !loginCaps.sms, act: onLoginByCode }
        : { text: loading ? '登录中…' : (loginCaps.password ? '登录' : '暂无可用登录方式'), busy: loading || !loginCaps.password, act: onLoginByPassword }

  /** 标题/副标题随步骤切换；小程序端为平台登录文案
   * 改动说明：屏1 副标题由"验证后自动登录"改为直白点明"自动创建账号"，
   * 让登录即注册的告知更透明（协议勾选之外的第二重知情告知），减轻强制感；
   * 屏1 标题由"手机号登录"改为"验证码登录"，与密码屏"密码登录"成对称语义 */
  const heading = isMiniProgram
    ? { title: '登录', sub: '使用当前平台账号快速登录' }
    : step === 'phone'
      ? { title: '验证码登录', sub: '未注册的手机号将自动创建账号并登录' }
      : step === 'code'
        ? { title: '输入验证码', sub: `验证码已发送至 ${phone.slice(0, 3)}****${phone.slice(7)}` }
        : { title: '密码登录', sub: '使用手机号密码登录' }

  /** 顶栏返回：屏2/屏3 先回屏1，屏1 才退出登录页 */
  const onBack = () => {
    setMsg('')
    if (step === 'phone') Taro.navigateBack()
    else setStep('phone')
  }

  return (
    <PageLayout nav={<NavBar title='登录' showBack onBack={onBack} />}>
      <View
        className='auth-scaffold'
        style={{ backgroundColor: t.bgPage, minHeight: scaffoldMin || undefined }}
      >
        <Text className='auth-title' style={{ ...fs(24), color: t.textPrimary }}>{heading.title}</Text>
        <Text className='auth-sub' style={{ ...fs(13), color: t.textSecondary }}>{heading.sub}</Text>

        {!isMiniProgram && (step !== 'code' ? phoneField : null)}

        {!isMiniProgram && step === 'code' && (
          <View className='auth-field' style={{ backgroundColor: t.bgInput, borderColor: t.border }}>
            <Icon name='shield' size={18} color={t.textTertiary} />
            <Input
              className='auth-input'
              style={{ ...fs(15), color: t.textPrimary }}
              type='number'
              maxlength={6}
              placeholder='请输入6位验证码'
              placeholderClass='auth-ph'
              value={code}
              onInput={(e) => setCode(e.detail.value)}
            />
            <Text
              className='auth-link'
              style={{ ...fs(13), color: countdown > 0 ? t.textTertiary : t.primaryText }}
              onClick={onSendCode}
            >{countdown > 0 ? `${countdown}s 后重发` : '重新获取'}</Text>
          </View>
        )}

        {!isMiniProgram && step === 'password' && (
          <>
            <View className='auth-field' style={{ backgroundColor: t.bgInput, borderColor: t.border }}>
              <Icon name='lock' size={18} color={t.textTertiary} />
              <Input
                className='auth-input'
                style={{ ...fs(15), color: t.textPrimary }}
                password
                placeholder='请输入密码'
                placeholderClass='auth-ph'
                value={password}
                onInput={(e) => setPassword(e.detail.value)}
              />
            </View>
            {/* 2026-12-12：未设过密码的账号（验证码注册用户）密码登录必然失败，给出明确出路；租户关闭短信登录时不显示 */}
            {loginCaps.sms && (
              <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 8 }}>
                未设置密码？
                <Text style={{ color: t.primaryText }} onClick={() => { setMsg(''); setStep('phone') }}>用验证码登录</Text>
              </Text>
            )}
          </>
        )}

        {!!msg && <Text className='auth-msg' style={{ ...fs(13), color: t.danger }}>{msg}</Text>}

        {/* 主按钮。改动说明（2026-12-14）：小程序端改用原生 Button（View 承载的按钮在真机上
            手指点按会被视图层 touch 处理判废），RN/H5 仍用 View；onClick 恒绑定、忙碌态在函数内早退 */}
        {process.env.TARO_ENV === 'weapp' ? (
          <Button
            className='auth-btn auth-btn-native'
            style={{ backgroundColor: primary.busy ? t.textTertiary : t.primary }}
            hoverClass='auth-btn-hover'
            onClick={() => { if (!primary.busy) primary.act() }}
          >
            <Text className='auth-btn-text' style={{ ...fs(16), color: t.textOnPrimary }}>{primary.text}</Text>
          </Button>
        ) : (
          <View className='auth-btn' style={{ backgroundColor: primary.busy ? t.textTertiary : t.primary }} onClick={() => { if (!primary.busy) primary.act() }}>
            <Text className='auth-btn-text' style={{ ...fs(16), color: t.textOnPrimary }}>{primary.text}</Text>
          </View>
        )}

        {agreeRow}

        {/* 弹性留白：把切换链接与图标行顶到屏幕底部（minHeight 跨端撑满） */}
        <View className='auth-grow' />

        {!isMiniProgram && bottomArea}
      </View>
    </PageLayout>
  )
}
