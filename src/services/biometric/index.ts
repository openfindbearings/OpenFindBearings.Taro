/**
 * 生物识别服务（默认实现：小程序 / H5）
 *
 * 职责：统一封装「指纹/人脸解锁 + 安全存储」能力，供 request 层与设置页调用。
 * 小程序与 H5 没有系统级安全存储（无 Keystore/Keychain），也没有可靠的生物识别门禁，
 * 因此默认实现一律返回「不支持」，界面据此隐藏入口。
 * RN 端由同目录 index.rn.ts 覆盖（Metro 按 .rn.ts 后缀优先解析）。
 */

/** 生物识别解锁结果 */
export type UnlockResult = 'success' | 'failed' | 'cancelled' | 'unsupported'

/** 本机是否支持生物识别（默认端恒不支持） */
export async function isSupported(): Promise<boolean> {
  return false
}

/** 是否打开了指纹开关（默认端无指纹，恒 false） */
export async function isSwitchOn(): Promise<boolean> {
  return false
}

/** 是否已开启指纹登录（默认端无凭证，恒 false） */
export async function isEnabled(): Promise<boolean> {
  return false
}

/** 本机是否存在门闩条目（默认端恒 false） */
export async function hasLatch(): Promise<boolean> {
  return false
}

/** 本机是否存有受保护凭证（默认端无安全存储，恒 false） */
export async function hasCredential(): Promise<boolean> {
  return false
}

/** 应用门禁校验（默认端无生物识别，恒 false） */
export async function unlockGate(): Promise<boolean> {
  return false
}

/** 写入开关标记（默认端无操作） */
export async function setEnabled(_enabled: boolean): Promise<void> {
  // 默认端不支持，无需持久化
}

/** 写入受生物识别保护的凭证（默认端无安全存储，返回 false 表示降级） */
export async function saveProtected(_value: string): Promise<boolean> {
  return false
}

/**
 * 读取受生物识别保护的凭证（默认端无安全存储，返回 null）。
 * 注意：不在此处触发任何弹窗，调用方按返回值决定是否降级。
 */
export async function readProtected(): Promise<string | null> {
  return null
}

/** 只清除令牌条目（默认端无操作） */
export async function clearToken(): Promise<void> {
  // 默认端无安全存储
}

/** 清除受保护凭证（默认端无操作） */
export async function clearProtected(): Promise<void> {
  // 默认端无安全存储
}

/** 写入受保护凭证并完成生物识别校验（默认端无安全存储，直接返回 false） */
export async function storeProtected(_value: string, _reason: string): Promise<boolean> {
  return false
}

/** 触发一次生物识别校验（默认端不支持） */
export async function verify(_reason?: string): Promise<UnlockResult> {
  return 'unsupported'
}
