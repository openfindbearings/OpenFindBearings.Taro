import type { SocialPlatform, SocialProvider } from './types'

/**
 * 第三方登录能力（支付宝小程序端）。
 * my.getAuthCode 取一次性 authCode，由 BFF 转给 Identity 换支付宝用户标识。
 */

/** 支付宝小程序端支持第三方登录 */
export function isSocialSupported(): boolean {
  return true
}

/** 支付宝小程序端可用平台 */
export function getSocialPlatforms(): SocialPlatform[] {
  return [{ provider: 'alipay-mini', label: '支付宝一键登录' }]
}

/** 调用 my.getAuthCode 取一次性登录 code；运行环境缺失或失败返回 null */
export async function getSocialCode(provider: SocialProvider): Promise<string | null> {
  if (provider !== 'alipay-mini') return null
  try {
    const myApi = (globalThis as {
      my?: {
        getAuthCode?: (options: {
          scopes: string
          success?: (res: { authCode?: string }) => void
          fail?: () => void
        }) => void
      }
    }).my
    if (!myApi || typeof myApi.getAuthCode !== 'function') return null
    return await new Promise<string | null>((resolve) => {
      myApi.getAuthCode!({
        scopes: 'auth_base',
        success: (res) => resolve(res?.authCode || null),
        fail: () => resolve(null)
      })
    })
  } catch {
    return null
  }
}
