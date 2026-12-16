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
 * - 存储拆成两段：门闩（强生物认证，只存 1 字节）负责弹指纹，令牌（Keystore 加密、
 *   不要求用户认证）负责存放真正的 refresh token。原因是带认证的密钥每次使用都要
 *   弹指纹，而令牌刷新（约每小时一次）会静默重写令牌，不能每次都弹窗。
 */

import * as Keychain from 'react-native-keychain'
import { Platform } from 'react-native'
import { getItem, setItem, removeItem } from '../../utils/storage'

/** 开关标记键（普通存储，非敏感） */
const ENABLED_KEY = 'biometric_enabled'
/** 门闩服务名：只存 1 字节标记，读取时触发系统生物识别；老版本曾把整串 token 存这里 */
const SERVICE = 'com.bearingbang.auth'
/** 令牌服务名：AES-GCM 加密但不要求认证，令牌刷新时静默更新（不弹框），老版本无此条目 */
const SERVICE_TOKEN = 'com.bearingbang.auth.token'
/** 安全存储中的用户名占位（Keychain 要求成对写入） */
const USERNAME = 'refresh_token'
/** 门闩占位值：读到它就是「已开启指纹」，不是真正的令牌 */
const LATCH = '1'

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

/**
 * 用户是否打开了指纹开关（只读普通存储中的意图标记，不校验凭证）。
 * 改动说明（2026-12-16 半残状态修复）：标记与安全存储凭证可能不同步，
 * 业务判断「现在能否走指纹」必须用 isEnabled()，本函数只用于识别并自愈残留标记。
 */
export async function isSwitchOn(): Promise<boolean> {
  return (await getItem(ENABLED_KEY)) === '1'
}

/**
 * 指纹登录当前是否真正可用。
 * 改动说明（2026-12-16 半残状态修复）：原实现只看开关标记，令牌失效/换绑等路径
 * clearTokens 删掉门闩后标记仍为开，getRefreshToken 会进入指纹分支却读不到凭证，
 * 既不弹框也不回退明文，冷启动直接变未登录。现要求「标记开 + 门闩与令牌都在」才算开启。
 */
export async function isEnabled(): Promise<boolean> {
  return (await isSwitchOn()) && (await hasCredential())
}

/**
 * 本机是否存有受保护凭证（2026-12-14 应用门禁）。
 * 只查条目存在性（hasGenericPassword 不解密、不弹框），且必须「门闩 + 令牌」都在：
 * 只查令牌会漏掉「退出登录后 latch 已删、令牌条目残留」的情况——那种状态下指纹永远验不过，
 * 用户会被锁在遮罩上只能改验证码登录（真机实测踩到，2026-12-14）。
 * 退出登录时令牌条目与门闩一并删除，据此区分「没有可解锁的凭证」与「指纹没通过」。
 */
export async function hasCredential(): Promise<boolean> {
  try {
    const [latch, token] = await Promise.all([
      Keychain.hasGenericPassword({ service: SERVICE }),
      Keychain.hasGenericPassword({ service: SERVICE_TOKEN }),
    ])
    return !!latch && !!token
  } catch {
    return false
  }
}

/**
 * 本机是否存在门闩条目（只查存在性，不触发认证弹窗）。
 * 改动说明（2026-12-16 半残状态修复）：用于区分「标记开着且门闩完好」与
 * 「标记开着但门闩已丢失」的残局，后者需要在写入令牌时自愈关闭开关。
 */
export async function hasLatch(): Promise<boolean> {
  try {
    return await Keychain.hasGenericPassword({ service: SERVICE })
  } catch {
    return false
  }
}

/**
 * 应用门禁校验（2026-12-14 应用门禁）。
 * 只读门闩走一次强制生物认证，不取令牌——用于切后台超过阈值回到前台时重新解锁，
 * 与令牌刷新解耦（刷新走令牌条目，本来就不弹框）。
 */
export async function unlockGate(): Promise<boolean> {
  try {
    const latch = await Keychain.getGenericPassword({
      service: SERVICE,
      authenticationPrompt: { title: '验证指纹以继续', cancel: '取消' },
    })
    return !!latch
  } catch {
    return false
  }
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
 * 写入受保护的门闩（强生物认证）。
 * accessControl 使用 BIOMETRY_CURRENT_SET：录入的生物特征变更后凭证自动失效，
 * 防止他人新增自己的指纹后解锁。
 *
 * 改动说明（2026-12-13）：keychain 由 8.2.0 升到 9.2.3。8.x 在 Android 上只要带
 * accessControl 就用 RSA/ECB 加密，单块上限约 245 字节，而 refresh token 约 2.6KB，
 * 必然抛 IllegalBlockSizeException（真机表现为「开启指纹失败」）。9.x 的 Android
 * 生物识别存储改为 AES-GCM（CipherStorageKeystoreAesGcm），无长度限制；
 * 但该密钥要求用户认证，每次使用都会弹指纹，因此只在这里存 1 字节门闩。
 * authenticationPrompt.cancel 必须显式传：缺省时 keychain 不会设置 BiometricPrompt
 * 的 negative button，androidx.biometric 1.1.0 会抛 IllegalArgumentException。
 */
async function writeLatch(): Promise<void> {
  await Keychain.setGenericPassword(USERNAME, LATCH, {
    service: SERVICE,
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    securityLevel: Keychain.SECURITY_LEVEL.ANY,
    authenticationPrompt: { title: '验证指纹以开启', cancel: '取消' },
  })
}

/**
 * 写入令牌（Keystore 加密，不要求用户认证）。
 * 供开启指纹时首次写入，以及每次令牌刷新后静默更新——此路径不弹指纹框。
 */
export async function saveProtected(value: string): Promise<boolean> {
  try {
    await Keychain.setGenericPassword(USERNAME, value, {
      service: SERVICE_TOKEN,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      securityLevel: Keychain.SECURITY_LEVEL.ANY,
    })
    return true
  } catch {
    // 设备不支持、系统拒绝写入时降级为 false
    return false
  }
}

/**
 * 读取受保护凭证（会弹系统生物识别框）。
 * 先读门闩触发指纹校验，通过后再从令牌条目取 refresh token；
 * 用户取消或校验失败时返回 null，由调用方走未登录流程。
 */
export async function readProtected(): Promise<string | null> {
  try {
    const latch = await Keychain.getGenericPassword({
      service: SERVICE,
      authenticationPrompt: { title: '验证指纹以登录', cancel: '取消' },
    })
    if (!latch) return null
    // 兼容旧版：早期实现把整串 refresh token 直接存在门闩服务下，读到即迁移到新条目
    if (latch.password !== LATCH) {
      const legacy = latch.password
      await Keychain.setGenericPassword(USERNAME, legacy, {
        service: SERVICE_TOKEN,
        accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      })
      await writeLatch()
      return legacy
    }
    const res = await Keychain.getGenericPassword({ service: SERVICE_TOKEN })
    return res ? res.password : null
  } catch {
    return null
  }
}

/**
 * 只清除令牌条目、保留门闩。
 * 改动说明（2026-12-16 半残状态修复）：令牌自然过期/合并吊销时只清令牌，
 * 门闩与开关标记保持完整，用户重新登录后仍可继续用指纹解锁，不再制造半残状态。
 */
export async function clearToken(): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: SERVICE_TOKEN })
  } catch {
    // 条目本就不存在时忽略
  }
}

/** 清除受保护凭证（令牌与门闩一并删除） */
export async function clearProtected(): Promise<void> {
  await clearToken()
  try {
    await Keychain.resetGenericPassword({ service: SERVICE })
  } catch {
    // 凭证本就不存在时忽略
  }
}

/**
 * 写入受保护凭证并确保用户通过一次生物识别校验。
 * Android：门闩密钥要求用户认证，写入门闩时系统就会弹一次指纹框，写入成功即代表校验通过；
 * iOS：Keychain 写入不触发认证，需读取一次确认。
 * 任一步失败都会清掉刚写入的凭证，回滚到未开启状态。
 */
export async function storeProtected(value: string, reason: string): Promise<boolean> {
  if (!(await saveProtected(value))) return false
  try {
    await writeLatch()
  } catch {
    await clearProtected()
    return false
  }
  if (Platform.OS === 'android') return true
  const verified = await verify(reason)
  if (verified !== 'success') {
    await clearProtected()
    return false
  }
  return true
}

/**
 * 触发一次生物识别校验（不读取令牌）。
 * 用于登录页的重试入口等只需确认身份的场景。
 */
export async function verify(reason?: string): Promise<UnlockResult> {
  const supported = await isSupported()
  if (!supported) return 'unsupported'
  try {
    const res = await Keychain.getGenericPassword({
      service: SERVICE,
      authenticationPrompt: { title: reason || '验证指纹以解锁', cancel: '取消' },
    })
    return res ? 'success' : 'failed'
  } catch (e: any) {
    // 各平台取消/失败的错误文案不一致，按关键字归类，其余按失败处理
    const message = String(e?.message || '')
    if (/cancel/i.test(message)) return 'cancelled'
    return 'failed'
  }
}
