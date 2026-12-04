// 待评价页（v1.0.5 合并）：入口已并入「我的评价」的待评价页签，本页仅保留为旧链接与页面栈恢复的重定向页。
// 改动说明（2026-12-04）：全部功能只保留「我的评价」，不再单独暴露待评价入口；旧路径直接 redirectTo 到新入口。
import Taro, { useLoad } from '@tarojs/taro'
import { View } from '@tarojs/components'

/** 待评价旧路径重定向页 */
export default function PendingReviewsRedirectPage() {
  useLoad((options) => {
    const merchantId = (options as Record<string, string | undefined>)?.merchantId
    const query = merchantId ? `&merchantId=${merchantId}` : ''
    Taro.redirectTo({ url: `/pages/my/reviews?tab=pending${query}` })
  })

  return <View />
}