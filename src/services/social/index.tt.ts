import Taro from '@tarojs/taro'
import type { SocialPlatform, SocialProvider } from './types'

/**
 * 第三方登录能力（抖音小程序端）。
 * tt.login 的 code 由 BFF 转给 Identity 换 openid；抖音无手机号快速验证组件。
 */

/** 抖音小程序端支持第三方登录 */
export function isSocialSupported(): boolean {
  return true
}

/** 抖音小程序端可用平台 */
export function getSocialPlatforms(): SocialPlatform[] {
  return [{ provider: 'douyin-mini', label: '抖音一键登录' }]
}

/** 调用 tt.login 取一次性登录 code；失败返回 null 交页面提示 */
export async function getSocialCode(provider: SocialProvider): Promise<string | null> {
  if (provider !== 'douyin-mini') return null
  try {
    const result = await Taro.login()
    return result.code || null
  } catch {
    return null
  }
}
