import type { SocialPlatform, SocialProvider } from './types'

/**
 * 第三方登录能力（默认端：H5 / App）。
 * App 与 H5 没有小程序登录接口，统一返回不支持，登录页据此隐藏入口。
 */

/** 当前端是否支持第三方登录 */
export function isSocialSupported(): boolean {
  return false
}

/** 当前端可用的平台列表 */
export function getSocialPlatforms(): SocialPlatform[] {
  return []
}

/** 取小程序登录 code；不支持时返回 null */
export async function getSocialCode(_provider: SocialProvider): Promise<string | null> {
  return null
}
