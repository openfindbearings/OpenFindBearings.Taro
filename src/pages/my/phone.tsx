// 绑定 / 更换手机号（2026-12-12）
// 未绑定：验证新号即绑定（mode=bind）；
// 已绑定：旧号 + 新号双验证（mode=change），旧号丢失时小程序内可用当前平台身份替代旧号验证。
import { useEffect, useRef, useState } from 'react'
import { View, Text, Input, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getSocialCode, getSocialPlatforms } from '../../services/social'
import { request } from '../../services/request'
import { API } from '../../services/config'
import '../auth/auth.scss'
import './phone.scss'

definePageConfig({ disableScroll: true })

/** 验证码重发倒计时秒数（服务端另有 60 秒频控兜底） */
const RESEND_SECONDS = 60

/** 展示用手机号脱敏：E.164 取后 11 位再打码 */
function formatPhone(phone?: string): string {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '')
  const local = digits.length > 11 ? digits.slice(-11) : digits
  return local.length === 11 ? `${local.slice(0, 3)}****${local.slice(7)}` : phone
}

export default function BindPhonePage() {
  const t = useTheme()
  const fs = useFs()
  const user = useAuthStore((s) => s.user)
  const bindPhone = useAuthStore((s) => s.bindPhone)
  const sendCode = useAuthStore((s) => s.sendCode)
  // 改动说明（2026-12-14 账号合并）：号码被占用的合并路径需要切换到手机号账号，复用验证码登录
  const loginSms = useAuthStore((s) => s.loginSms)

  /** 撞号合并进行中：为真时页面保持「绑定」形态，避免切号后闪成「更换手机号」。须在 isChanging 之前声明 */
  const [merging, setMerging] = useState(false)

  /**
   * 当前是否已绑定手机号：决定绑定模式还是更换模式。
   * 改动说明（2026-12-14）：合并过程中排除判定——撞号合并先用同一条验证码登录手机号账号，
   * 登录态一更新 user.phoneNumber 就有值，若不加 merging 守卫，页面会在跳转前闪成「更换手机号」界面
   */
  const isChanging = !merging && !!user?.phoneNumber

  const [newPhone, setNewPhone] = useState('')
  const [newCode, setNewCode] = useState('')
  const [oldCode, setOldCode] = useState('')
  /** 旧号无法接收验证码时，改用当前平台身份验证 */
  const [useSocialProof, setUseSocialProof] = useState(false)
  // 改动说明（2026-12-13）：旧号与新号倒计时拆分。原实现共用一个 countdown，
  // 发完旧号码后新号码按钮同样被禁用 60 秒，换绑流程必然卡住发不出第二码
  const [oldCountdown, setOldCountdown] = useState(0)
  const [newCountdown, setNewCountdown] = useState(0)
  const [sendingOld, setSendingOld] = useState(false)
  const [sendingNew, setSendingNew] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [msg, setMsg] = useState('')
  const oldTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const newTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const socialPlatforms = getSocialPlatforms()

  useEffect(() => {
    return () => {
      if (oldTimerRef.current) clearInterval(oldTimerRef.current)
      if (newTimerRef.current) clearInterval(newTimerRef.current)
    }
  }, [])

  /**
   * 启动 60 秒重发倒计时（旧号/新号各自独立计时）。
   * 改动说明（2026-12-13）：由共用 countdown 改为按发送目标传入对应 setter 与 timer，
   * 两个发送按钮互不阻塞。
   */
  const startCountdown = (
    setValue: (v: number | ((prev: number) => number)) => void,
    timerRef: React.MutableRefObject<ReturnType<typeof setInterval> | null>
  ) => {
    setValue(RESEND_SECONDS)
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = setInterval(() => {
      setValue((prev) => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current)
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }

  /** 校验手机号格式（中国大陆） */
  const isChineseMobile = (phone: string) => /^1[3-9]\d{9}$/.test(phone)

  /** 发送新号验证码（type=bind，与登录码隔离）。改动说明（2026-12-14）：倒计时/发送中守卫移到函数内，按钮 onClick 恒绑定 */
  const onSendNewCode = async () => {
    if (newCountdown > 0 || sendingNew) return
    setMsg('')
    if (!isChineseMobile(newPhone)) { setMsg('请输入正确的手机号'); return }
    setSendingNew(true)
    try {
      await sendCode(newPhone, 'bind')
      setNewCode('')
      startCountdown(setNewCountdown, newTimerRef)
    } catch (e: any) {
      setMsg(e?.message || '验证码发送失败，请稍后再试')
    } finally {
      setSendingNew(false)
    }
  }

  /** 发送旧号验证码（更换模式专用）。改动说明（2026-12-14）：守卫移到函数内，按钮 onClick 恒绑定 */
  const onSendOldCode = async () => {
    if (oldCountdown > 0 || sendingOld) return
    setMsg('')
    if (!user?.phoneNumber) { setMsg('当前账号未绑定手机号'); return }
    setSendingOld(true)
    try {
      await sendCode(user.phoneNumber, 'bind')
      setOldCode('')
      startCountdown(setOldCountdown, oldTimerRef)
    } catch (e: any) {
      setMsg(e?.message || '验证码发送失败，请稍后再试')
    } finally {
      setSendingOld(false)
    }
  }

  /**
   * 手机号变更成功后的收口：小程序端已自动静默重登，直接返回；
   * App/H5 无静默登录能力，回到登录页重新登录（换绑会吊销刷新令牌）。
   */
  const afterPhoneChanged = () => {
    setTimeout(() => {
      if (useAuthStore.getState().isLoggedIn) {
        Taro.navigateBack()
      } else {
        Taro.reLaunch({ url: '/pages/auth/login' })
      }
    }, 600)
  }

  /**
   * 号码已被占用、但当前微信空号可被吸收时的合并路径（2026-12-14）。
   * 用户能收到该号验证码说明手机在手边、当前登录态说明拥有微信空号，双向证明后才允许合并；
   * Identity 在冲突分支未消费验证码，这里先用同一条码登录手机号账号，再补绑微信触发空号吸收，
   * 后端 UserAccountMergeService 把收藏、关注、浏览记录、签到积分与成就迁到目标账号。
   */
  const confirmMergeAndSwitch = async () => {
    const res = await Taro.showModal({
      title: '该手机号已有账号',
      content: '继续将使用该手机号账号登录，你当前的收藏、关注、浏览记录与签到积分会合并到该账号。',
      confirmText: '合并',
      cancelText: '取消'
    })
    if (!res.confirm) return

    // 改动说明（2026-12-14）：先锁绑定形态再切号。loginSms 成功即让 user.phoneNumber 有值，
    // 不锁的话页面会在跳转前切成「更换手机号」界面（用户可见的状态闪烁）
    setMerging(true)
    setSubmitting(true)

    try {
      // 切到手机号账号：验证码仍有效，登录即注册逻辑不会给已存在账号重复建号
      await loginSms(newPhone, newCode)
    } catch (err: any) {
      // 登录未成功：仍是原来的微信空号，恢复可编辑状态
      setMerging(false)
      setSubmitting(false)
      const text = err?.message || '登录该账号失败，请稍后重试'
      setMsg(text)
      Taro.showToast({ title: text, icon: 'none', duration: 2500 })
      return
    }

    // 已切到手机号账号：后续补绑即使失败也不影响登录态，只需提示微信身份未挂上
    let bound = false
    try {
      const platform = socialPlatforms[0]
      if (platform) {
        const socialCode = await getSocialCode(platform.provider)
        if (socialCode) {
          await request(API.BIND_SOCIAL, {
            method: 'POST',
            data: { provider: platform.provider, code: socialCode }
          })
          bound = true
        }
      }
    } catch {
      bound = false
    }

    setSubmitting(false)
    Taro.showToast({
      title: bound ? '已合并到该账号' : '已切换到该账号，微信绑定失败',
      icon: bound ? 'success' : 'none',
      duration: bound ? 1500 : 2500
    })
    // 不重置 merging：保持绑定形态直到 reLaunch 替换整个页面栈
    setTimeout(() => Taro.reLaunch({ url: '/pages/home/index' }), 600)
  }

  /** 提交：绑定 / 更换。改动说明（2026-12-14）：守卫移到函数内，按钮 onClick 恒绑定 */
  const onSubmit = async () => {
    if (submitting) return
    setMsg('')
    if (!isChineseMobile(newPhone)) { setMsg('请输入正确的手机号'); return }
    if (!newCode) { setMsg('请输入新手机号验证码'); return }
    if (isChanging && !useSocialProof && !oldCode) { setMsg('请输入原手机号验证码'); return }

    setSubmitting(true)
    try {
      if (!isChanging) {
        try {
          await bindPhone({ mode: 'bind', phone: newPhone, code: newCode })
        } catch (e: any) {
          // 号码被占用且当前账号可吸收：转确认合并流程，验证码未被消费可继续使用
          if (e?.code === 'PHONE_OCCUPIED_CAN_MERGE') {
            await confirmMergeAndSwitch()
            return
          }
          throw e
        }
        Taro.showToast({ title: '绑定成功', icon: 'success' })
        afterPhoneChanged()
        return
      }

      // 更换模式：默认旧号验证；旧号丢失时用当前平台身份替代
      if (useSocialProof) {
        const platform = socialPlatforms[0]
        if (!platform) { setMsg('当前平台不支持身份验证'); setSubmitting(false); return }
        const code = await getSocialCode(platform.provider)
        if (!code) { setMsg('未获取到平台身份凭证，请重试'); setSubmitting(false); return }
        await bindPhone({
          mode: 'change',
          newPhone,
          newCode,
          verifyProvider: platform.provider,
          verifyCode: code
        })
      } else {
        await bindPhone({
          mode: 'change',
          oldPhone: user!.phoneNumber!,
          oldCode,
          newPhone,
          newCode
        })
      }
      Taro.showToast({ title: '手机号已更新', icon: 'success' })
      afterPhoneChanged()
    } catch (e: any) {
      // 改动说明（2026-12-14）：红字在小屏/键盘收起过程中可能被挤出可视区，
      // 追加系统 toast 保证任何失败都有可见反馈
      const text = e?.message || '操作失败，请稍后重试'
      setMsg(text)
      Taro.showToast({ title: text, icon: 'none', duration: 2500 })
    } finally {
      setSubmitting(false)
    }
  }

  /** 通用输入行 */
  const inputRow = (icon: string, placeholder: string, value: string, onChange: (v: string) => void, extra?: React.ReactNode) => (
    <View className='auth-field' style={{ backgroundColor: t.bgInput, borderColor: t.border }}>
      <Icon name={icon} size={18} color={t.textTertiary} />
      <Input
        className='auth-input'
        style={{ ...fs(15), color: t.textPrimary }}
        type='number'
        maxlength={11}
        // 改动说明（2026-12-14）：仅小程序端关闭键盘推整页，避免输入框失焦重排把这次点按判废
        {...(process.env.TARO_ENV === 'weapp' ? { adjustPosition: false } : {})}
        placeholder={placeholder}
        placeholderClass='auth-ph'
        value={value}
        onInput={(e) => onChange(e.detail.value)}
      />
      {extra}
    </View>
  )

  return (
    <PageLayout nav={<NavBar title={isChanging ? '更换手机号' : '绑定手机号'} showBack onBack={() => Taro.navigateBack()} />}>
      <View className='bind-phone-page' style={{ backgroundColor: t.bgPage }}>
        <View className='bind-phone-hero'>
          <Icon name='phone' size={40} color={t.primary} />
          <Text className='bind-phone-title' style={{ ...fs(18), color: t.textPrimary }}>
            {isChanging ? `当前手机号 ${formatPhone(user?.phoneNumber)}` : '尚未绑定手机号'}
          </Text>
          <Text className='bind-phone-sub' style={{ ...fs(13), color: t.textSecondary }}>
            {isChanging
              ? '更换后原号码将被释放，可用新号码登录'
              : '绑定手机号后可发布寻货、提交评价、申请入驻等'}
          </Text>
        </View>

        {/* 更换模式：先验证原手机号（旧号丢失可切换为平台身份验证） */}
        {isChanging && !useSocialProof && (
          <View className='bind-phone-block'>
            <Text className='bind-phone-label' style={{ ...fs(13), color: t.textSecondary }}>验证原手机号</Text>
            {inputRow('shield', '原手机号验证码', oldCode, setOldCode, (
              <Text
                className='auth-link'
                style={{ ...fs(13), color: oldCountdown > 0 ? t.textTertiary : t.primaryText }}
                onClick={onSendOldCode}
              >{oldCountdown > 0 ? `${oldCountdown}s` : sendingOld ? '发送中…' : '发送验证码'}</Text>
            ))}
            <Text
              className='bind-phone-switch'
              style={{ ...fs(13), color: t.primaryText }}
              onClick={() => { setMsg(''); setUseSocialProof(true) }}
            >无法接收原手机号验证码？用当前平台身份验证</Text>
          </View>
        )}

        {/* 更换模式 + 平台身份验证的提示 */}
        {isChanging && useSocialProof && (
          <View className='bind-phone-block'>
            <Text className='bind-phone-label' style={{ ...fs(13), color: t.textSecondary }}>
              将使用当前平台账号验证你的身份，无需原手机号验证码
            </Text>
            <Text
              className='bind-phone-switch'
              style={{ ...fs(13), color: t.primaryText }}
              onClick={() => { setMsg(''); setUseSocialProof(false) }}
            >改回原手机号验证</Text>
          </View>
        )}

        {/* 新手机号 */}
        <View className='bind-phone-block'>
          <Text className='bind-phone-label' style={{ ...fs(13), color: t.textSecondary }}>新手机号</Text>
          {inputRow('phone', '请输入新手机号', newPhone, setNewPhone)}
          {inputRow('shield', '新手机号验证码', newCode, setNewCode, (
            <Text
              className='auth-link'
              style={{ ...fs(13), color: newCountdown > 0 ? t.textTertiary : t.primaryText }}
              onClick={onSendNewCode}
            >{newCountdown > 0 ? `${newCountdown}s` : sendingNew ? '发送中…' : '发送验证码'}</Text>
          ))}
        </View>

        {!!msg && <Text className='auth-msg' style={{ ...fs(13), color: t.danger }}>{msg}</Text>}

        {/* 提交按钮。改动说明（2026-12-14）：微信端改用原生 Button——真机上手点在
            由 View 承载的按钮上会被 Taro 视图层的 touch 处理判废（工具内派发事件可触发、
            手指触摸无反应），原生 button 走自身事件通道不经过该路径；RN/H5 仍用 View。 */}
        {process.env.TARO_ENV === 'weapp' ? (
          <Button
            className='auth-btn auth-btn-native'
            style={{ backgroundColor: submitting ? t.textTertiary : t.primary }}
            hoverClass='auth-btn-hover'
            onClick={onSubmit}
          >
            <Text className='auth-btn-text' style={{ ...fs(16), color: t.textOnPrimary }}>
              {submitting ? '提交中…' : isChanging ? '确认更换' : '确认绑定'}
            </Text>
          </Button>
        ) : (
          <View
            className='auth-btn'
            style={{ backgroundColor: submitting ? t.textTertiary : t.primary }}
            onClick={onSubmit}
          >
            <Text className='auth-btn-text' style={{ ...fs(16), color: t.textOnPrimary }}>
              {submitting ? '提交中…' : isChanging ? '确认更换' : '确认绑定'}
            </Text>
          </View>
        )}

        <Text className='bind-phone-tip' style={{ ...fs(12), color: t.textTertiary }}>
          手机号用于账号登录、找回与商家联系，请使用本人常用号码；若该号码已有账号，确认后会合并到该账号
        </Text>
      </View>
    </PageLayout>
  )
}