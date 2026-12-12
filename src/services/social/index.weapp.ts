import Taro from '@tarojs/taro'
import type { SocialPlatform, SocialProvider } from './types'

/**
 * 第三方登录能力（微信小程序端）。
 * wx.login 的 code 由 BFF 转给 Identity 换 openid；个人主体与未认证小程序同样可用。
 * 手机号快速验证需企业主体 + 微信认证，当前不接入。
 */

/** 微信小程序端支持第三方登录 */
export function isSocialSupported(): boolean {
  return true
}

/** 微信小程序端可用平台 */
export function getSocialPlatforms(): SocialPlatform[] {
  return [{ provider: 'wechat-mini', label: '微信一键登录' }]
}

/** 调用 wx.login 取一次性登录 code；失败返回 null 交页面提示 */
export async function getSocialCode(provider: SocialProvider): Promise<string | null> {
  if (provider !== 'wechat-mini') return null
  try {
    const result = await Taro.login()
    return result.code || null
  } catch {
    return null
  }
}
