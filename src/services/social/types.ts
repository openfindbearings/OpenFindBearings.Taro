/**
 * 第三方登录公共类型。
 * 单独成文件而非放在 index.ts，避免 .weapp/.tt 平台文件从 ./index 导入时解析到自身。
 */

/** 传给 Identity 的 provider 键 */
export type SocialProvider = 'wechat-mini' | 'douyin-mini' | 'alipay-mini'

/** 当前端可用的一个小程序平台 */
export interface SocialPlatform {
  /** provider 键 */
  provider: SocialProvider
  /** 登录按钮展示文案 */
  label: string
}
