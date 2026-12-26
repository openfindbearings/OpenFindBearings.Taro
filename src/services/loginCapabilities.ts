import { request } from './request'
import { API } from './config'

/** 登录能力：由 Identity 按租户配置计算，BFF 透传；仅布尔值与场景字典，无任何密钥。 */
export interface LoginCapabilities {
  password: boolean
  sms: boolean
  social: boolean
  scenarios: Record<string, boolean>
}

/** 必需能力兜底：能力接口失败时仅展示必需项（短信/密码/微信小程序），隐藏全部可选项。 */
export const FALLBACK_LOGIN_CAPABILITIES: LoginCapabilities = {
  password: true,
  sms: true,
  social: true,
  scenarios: { 'wechat-miniprogram': true }
}

/** 查询当前租户公开登录能力；失败或响应异常一律返回必需项兜底。 */
export async function getLoginCapabilities(): Promise<LoginCapabilities> {
  try {
    const res = await request<Partial<LoginCapabilities> & { success?: boolean }>(API.LOGIN_CAPABILITIES, { auth: false })
    if (!res || res.success === false) return FALLBACK_LOGIN_CAPABILITIES
    return {
      password: res.password !== false,
      sms: res.sms !== false,
      social: res.social !== false,
      scenarios: res.scenarios || FALLBACK_LOGIN_CAPABILITIES.scenarios
    }
  } catch {
    return FALLBACK_LOGIN_CAPABILITIES
  }
}

/** 判断某个登录场景是否可用（未返回的场景视为不可用）。 */
export function isScenarioAvailable(caps: LoginCapabilities, scenarioKey: string): boolean {
  return Boolean(caps.scenarios && caps.scenarios[scenarioKey])
}
