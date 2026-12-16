// 应用门禁遮罩（RN 端，2026-12-14）
// 定位：指纹不是登录方式，而是「本地凭证解锁器」。开启指纹并存有凭证后：
//   - 冷启动：会话恢复时进入锁定态并自动触发一次系统指纹校验；
//   - 切后台超过阈值再回前台：由本组件主动上锁并要求指纹，防止手机被顺手拿走直接看到内容。
// 阈值取 5 分钟：复制型号切回 App 查价这类高频动作不该反复弹框（与微信/支付宝手势密码超时同口径）。
// 指纹死活过不了时必须留补救出口（用户明确要求）：遮罩上给「用验证码登录」，走退出登录回登录页。
// 退出登录后凭证已被清除，hasCredential 为 false，本组件自然不放锁。
// 改动说明（2026-12-16 解锁交互与性能修复）：
//   1. 去掉「重试指纹」大按钮，改为中心指纹图标可点击；状态文字提示验证中 / 验证通过 / 验证失败。
//   2. 锁定出现时由本组件自动触发一次验证，失败后停在可点击重试状态，不再自动反复弹框。
//   3. 验证通过后不再等待 profile 网络请求，短暂显示「验证通过」即关闭遮罩（profile 由 store 后台恢复）。
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState, AppStateStatus, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import Taro from '@tarojs/taro'
import Icon from '../Icon'
import * as biometric from '../../services/biometric'
import { useAuthStore } from '../../stores/auth'

/** 后台停留超过该时长，回到前台需要重新验证指纹 */
const LOCK_TIMEOUT_MS = 5 * 60 * 1000
/** 验证通过提示停留时长，避免过快闪逝缺乏反馈 */
const SUCCESS_TIP_MS = 300

/** 解锁过程中的 UI 阶段 */
type UnlockPhase = 'idle' | 'verifying' | 'success' | 'failed'

interface AppLockGateProps {
  /** Taro RN 根容器传下来的页面树 */
  children?: ReactNode
}

/**
 * 应用门禁：包裹根节点，监听前后台切换，超时回到前台或冷启动有指纹凭证时要求指纹解锁。
 * 只在「已开启指纹 且 本机存有凭证」时生效，其余情况渲染子节点不干预。
 */
export default function AppLockGate({ children }: AppLockGateProps) {
  /** 后台超时锁定（本组件自己记账，冷启动锁定态在 store 里） */
  const [bgLocked, setBgLocked] = useState(false)
  /** 解锁状态机：决定文案与指纹图标是否可点 */
  const [phase, setPhase] = useState<UnlockPhase>('idle')
  /** 冷启动锁定态与验证入口（2026-12-14：取消指纹不再等于退出登录） */
  const coldLocked = useAuthStore((s) => s.locked)
  const retryColdUnlock = useAuthStore((s) => s.retryBiometricUnlock)
  const completeUnlock = useAuthStore((s) => s.completeUnlock)
  const locked = bgLocked || coldLocked
  /** 进入后台的时刻；null 表示当前在前台或未记录 */
  const backgroundedAt = useRef<number | null>(null)
  /** 上一次 App 状态，用于识别真正的「回到前台」 */
  const appState = useRef<AppStateStatus>(AppState.currentState)
  /** 防重入：系统指纹框弹出期间重复触发会叠加多次认证请求 */
  const busyRef = useRef(false)
  /** 每次锁定周期只自动触发一次验证，失败后等待用户点击指纹图标重试 */
  const autoTriggeredRef = useRef(false)

  /**
   * 请求一次门禁校验。
   * 改动说明（2026-12-16）：验证通过后短暂展示「验证通过」再关闭遮罩；
   * 冷启动锁定由 store.retryBiometricUnlock 立即返回（profile 转后台），不再阻塞遮罩消失。
   */
  const unlock = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    setPhase('verifying')
    try {
      // 冷启动锁定走「读回凭证」这条链路：解锁的同时在后台恢复登录态；
      // 后台超时锁定只验门闩，会话本来就还在内存里
      const ok = coldLocked ? await retryColdUnlock() : await biometric.unlockGate()
      if (!ok) {
        setPhase('failed')
        return
      }
      setPhase('success')
      await new Promise((resolve) => setTimeout(resolve, SUCCESS_TIP_MS))
      if (coldLocked) {
        completeUnlock()
      } else {
        setBgLocked(false)
      }
    } catch {
      setPhase('failed')
    } finally {
      busyRef.current = false
    }
  }, [coldLocked, retryColdUnlock, completeUnlock])

  /** 锁定出现时自动触发一次验证；解锁后复位状态机与自动触发标记 */
  useEffect(() => {
    if (!locked) {
      autoTriggeredRef.current = false
      setPhase('idle')
      return
    }
    if (autoTriggeredRef.current) return
    autoTriggeredRef.current = true
    void unlock()
  }, [locked, unlock])

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next) => {
      const prev = appState.current
      appState.current = next

      // 只在进入后台时记时刻：iOS 上相机/来电会短暂 inactive，用它计时会误上锁
      if (next === 'background') {
        backgroundedAt.current = Date.now()
        return
      }
      if (next !== 'active' || prev === 'active') return

      const at = backgroundedAt.current
      backgroundedAt.current = null
      if (!at || Date.now() - at < LOCK_TIMEOUT_MS) return

      // 门禁只在「已开启 + 本机确有凭证」时生效；退出登录后凭证已删，直接放行
      if (!(await biometric.isEnabled()) || !(await biometric.hasCredential())) return
      // 改动说明（2026-12-16）：只置锁定态，由上面的锁定监听统一触发一次验证与状态文案
      setBgLocked(true)
    })
    return () => sub.remove()
  }, [])

  /** 指纹验不过的补救出口：只清本地登录态（凭证被生物识别保护、读不出来无法吊销），回登录页正常登录 */
  const goLogin = useCallback(async () => {
    try {
      await useAuthStore.getState().logoutLocal()
    } catch {
      // 清理失败也让用户能离开遮罩（clearTokens 内部各步均已兜底）
    }
    setBgLocked(false)
    Taro.reLaunch({ url: '/pages/auth/login' })
  }, [])

  /** 根据解锁阶段展示状态文字 */
  const statusText = phase === 'verifying'
    ? '正在验证指纹…'
    : phase === 'success'
      ? '验证通过'
      : phase === 'failed'
        ? '验证失败，点击指纹图标重试'
        : coldLocked
          ? '请验证指纹继续使用'
          : '离开超过 5 分钟，请验证指纹继续'

  return (
    <View style={styles.root}>
      {children}
      {/* 用原生 Modal 而非绝对定位遮罩：RN 端 Modal 独占一层，不参与页面布局，
          也不会因 Taro 容器结构导致遮盖不全；同时避免切后台快照泄露内容 */}
      <Modal visible={locked} animationType='fade' transparent={false} onRequestClose={() => { /* 返回键不解锁 */ }}>
        <View style={styles.panel}>
          {/* 指纹图标即重试入口：失败后点击重新弹系统指纹框，验证中禁用避免并发触发 */}
          <TouchableOpacity
            style={[styles.iconWrap, (phase === 'verifying' || phase === 'success') && styles.iconDisabled]}
            onPress={() => { void unlock() }}
            disabled={phase === 'verifying' || phase === 'success'}
            activeOpacity={0.7}
            accessibilityRole='button'
            accessibilityLabel='指纹验证'
          >
            <Icon name='fingerprint' size={40} color='#FFFFFF' />
          </TouchableOpacity>
          <Text style={styles.title}>已锁定</Text>
          <Text
            style={[
              styles.desc,
              phase === 'failed' && styles.descError,
              phase === 'success' && styles.descSuccess,
            ]}
          >
            {statusText}
          </Text>
          <TouchableOpacity style={styles.btn} onPress={() => { void goLogin() }} activeOpacity={0.6}>
            <Text style={styles.btnText}>用验证码登录</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  panel: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#111827', paddingHorizontal: 32 },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#8B5CF6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  iconDisabled: { opacity: 0.55 },
  title: { color: '#FFFFFF', fontSize: 20, fontWeight: '600', marginBottom: 10 },
  desc: { color: '#9CA3AF', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  descError: { color: '#F87171' },
  descSuccess: { color: '#34D399' },
  btn: { width: '100%', height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 28 },
  btnText: { color: '#9CA3AF', fontSize: 15 },
})
