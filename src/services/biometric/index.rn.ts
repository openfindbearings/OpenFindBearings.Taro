/**
 * 生物识别服务（RN 实现：Android / iOS）
 *
 * 职责：用系统安全存储（Android Keystore / iOS Keychain）保存 refresh token，
 * 并在读取时强制系统生物识别校验，实现「指纹/人脸解锁登录」。
 *
 * 设计要点：
 * - 开关标记（biometric_enabled）存在普通存储，凭证本身只存安全存储。
 * - 开启指纹时明文 refresh token 会被移除，避免「保护了个明文副本」的假安全。
 * - 读取凭证会弹系统指纹框；因此只在冷启动时读一次，运行期用内存副本（见 request.ts）。
 */

import * as Keychain from 'react-native-keychain'
import { getItem, setItem, removeItem } from '../../utils/storage'

/** 开关标记键（普通存储，非敏感） */
const ENABLED_KEY = 'biometric_enabled'
/** 安全存储服务名，改动会导致老凭证读不到，勿随意变更 */
const SERVICE = 'com.bearingbang.auth'
/** 安全存储中的用户名占位（Keychain 要求成对写入） */
const USERNAME = 'refresh_token'

/** 生物识别解锁结果 */
export type UnlockResult = 'success' | 'failed' | 'cancelled' | 'unsupported'

/**
 * 本机是否支持生物识别。
 * getSupportedBiometryType 在设备无指纹/人脸或用户未录入时返回 null。
 */
export async function isSupported(): Promise<boolean> {
  try {
    const type = await Keychain.getSupportedBiometryType()
    return !!type
  } catch {
    return false
  }
}

/** 是否已开启指纹登录 */
export async function isEnabled(): Promise<boolean> {
  return (await getItem(ENABLED_KEY)) === '1'
}

/** 写入开关标记 */
export async function setEnabled(enabled: boolean): Promise<void> {
  if (enabled) {
    await setItem(ENABLED_KEY, '1')
  } else {
    await removeItem(ENABLED_KEY)
  }
}

/**
 * 写入受生物识别保护的凭证。
 * accessControl 使用 BIOMETRY_CURRENT_SET：录入的生物特征变更后凭证自动失效，
 * 防止他人新增自己的指纹后解锁。
 */
export async function saveProtected(value: string): Promise<boolean> {
  try {
    await Keychain.setGenericPassword(USERNAME, value, {
      service: SERVICE,
      accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      securityLevel: Keychain.SECURITY_LEVEL.ANY,
    })
    return true
  } catch {
    // 设备不支持、用户未录入生物特征、或系统拒绝写入时降级为 false
    return false
  }
}

/**
 * 读取受保护凭证（会弹系统生物识别框）。
 * 用户取消或校验失败时返回 null，由调用方走未登录流程。
 */
export async function readProtected(): Promise<string | null> {
  try {
    const res = await Keychain.getGenericPassword({
      service: SERVICE,
      authenticationPrompt: { title: '验证指纹以登录' },
    })
    return res ? res.password : null
  } catch {
    return null
  }
}

/** 清除受保护凭证 */
export async function clearProtected(): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE })
  } catch {
    // 凭证本就不存在时忽略
  }
}

/**
 * 触发一次生物识别校验（不读取凭证）。
 * 用于「开启指纹」时的身份确认，以及登录页的重试入口。
 */
export async function verify(reason?: string): Promise<UnlockResult> {
  const supported = await isSupported()
  if (!supported) return 'unsupported'
  try {
    const res = await Keychain.getGenericPassword({
      service: SERVICE,
      authenticationPrompt: { title: reason || '验证指纹以解锁' },
    })
    return res ? 'success' : 'failed'
  } catch (e: any) {
    // 各平台取消/失败的错误文案不一致，按关键字归类，其余按失败处理
    const message = String(e?.message || '')
    if (/cancel/i.test(message)) return 'cancelled'
    return 'failed'
  }
}
