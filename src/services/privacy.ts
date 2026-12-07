// 隐私同意（合规留痕）：本地记录已同意版本，登录后同步到服务端。
// 服务端版本号以 SystemConfig Privacy.PolicyVersion 为准，客户端上报仅作参考。
import { request } from './request'
import { API } from './config'
import { getItem, setItem } from '../utils/storage'
import { getCachedSiteConfig } from './config-api'

const PRIVACY_PENDING_KEY = 'privacy_consent_pending'

/** 隐私同意状态（与 API GET/POST /api/me/privacy-consent 对应） */
export interface PrivacyConsentState {
  policyVersion: string
  consentedVersion?: string | null
  consentedAt?: string | null
  needsConsent: boolean
}

/** 查询服务端隐私同意状态（登录态） */
export function getPrivacyConsent() {
  return request<PrivacyConsentState>(API.PRIVACY_CONSENT)
}

/** 记录隐私同意（登录态；版本号由服务端决定，参数仅作参考） */
export function consentPrivacy(policyVersion?: string) {
  return request<{ policyVersion: string; consentedAt?: string }>(API.PRIVACY_CONSENT, {
    method: 'POST',
    data: { policyVersion }
  })
}

/**
 * 补记挂起的隐私同意：未登录时点过同意，登录成功后同步服务端留痕。
 * 失败保留挂起标记，下次登录或启动重试；无挂起时为空操作。
 */
export function syncPendingPrivacyConsent() {
  getItem(PRIVACY_PENDING_KEY)
    .then((pending) => {
      if (pending !== 'true') return
      const target = getCachedSiteConfig()?.privacyPolicyVersion || '1.0.0'
      consentPrivacy(target)
        .then(() => setItem(PRIVACY_PENDING_KEY, 'false'))
        .catch(() => {
          // 同步失败保留挂起标记，下次再试
        })
    })
    .catch(() => {
      // 读取失败忽略，不阻断登录
    })
}