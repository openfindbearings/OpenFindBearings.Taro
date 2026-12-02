// 待评价页（v1.0.1 评价系统）：已谈成、窗口内、尚未评价的成交单，是评价功能的主入口。
// 改动说明：此前只有"提交成交回执成功"的瞬间弹一次评价面板，关掉后再无入口；本页补齐常驻入口。
import { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import NavBar from '../../components/NavBar'
import PageLayout from '../../platforms/PageLayout'
import LoginGuide from '../../components/LoginGuide'
import ReviewSheet from '../../components/ReviewSheet'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getMyPendingReviews, submitReview } from '../../services/merchant'
import { isReviewEnabled, isReviewAnonymousAllowed } from '../../services/config-api'

definePageConfig({ disableScroll: true })

/** 待评价项（与 BFF /mobile/me/pending-reviews 对齐） */
interface PendingItem {
  demandId: string
  partNumber: string
  brand?: string | null
  merchantId: string
  merchantName?: string | null
  feedbackAt?: string | null
  daysLeft: number
}

/** 待评价页 */
export default function PendingReviewsPage() {
  const t = useTheme()
  const fs = useFs()
  const router = useRouter()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [items, setItems] = useState<PendingItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [active, setActive] = useState<PendingItem | null>(null)

  const load = () => {
    if (!isLoggedIn) return
    getMyPendingReviews()
      .then((r) => setItems(r || []))
      .catch(() => setItems([]))
      .finally(() => setLoaded(true))
  }

  useDidShow(load)

  // 从商家详情带 merchantId 进来时只展示该商家的待评价
  const merchantFilter = (router.params as any)?.merchantId as string | undefined
  const visible = merchantFilter ? items.filter((it) => it.merchantId === merchantFilter) : items

  return (
    <PageLayout nav={<NavBar title='待评价' showBack />}>
      {!isLoggedIn ? (
        <LoginGuide icon='star' text='登录后查看待评价的成交' />
      ) : (
        <ScrollView scrollY style={{ flex: 1 }}>
          <View style={{ padding: 12 }}>
            {!isReviewEnabled() ? (
              <Text style={{ ...fs(13), color: t.textTertiary }}>评价功能暂未开放。</Text>
            ) : null}
            {isReviewEnabled() && loaded && visible.length === 0 ? (
              <Text style={{ ...fs(13), color: t.textTertiary }}>
                没有待评价的成交。谈成后 30 天内可评价商家。
              </Text>
            ) : null}

            {visible.map((it) => (
              <View key={it.demandId} style={{ backgroundColor: t.bgCard, borderRadius: 12, padding: 12, marginBottom: 10 }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ ...fs(15), color: t.textPrimary, flexShrink: 1 }} numberOfLines={1}>
                    {it.partNumber}{it.brand ? ` · ${it.brand}` : ''}
                  </Text>
                  <Text style={{ ...fs(11), color: it.daysLeft <= 3 ? '#EF4444' : t.textTertiary, marginLeft: 8 }}>
                    {it.daysLeft <= 0 ? '今天到期' : `剩 ${it.daysLeft} 天`}
                  </Text>
                </View>
                <Text style={{ ...fs(13), color: t.textSecondary, marginTop: 4 }}>
                  成交商家：{it.merchantName || '商家'}
                </Text>
                <View
                  onClick={() => setActive(it)}
                  style={{ marginTop: 10, height: 34, borderRadius: 17, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ ...fs(13), color: '#FFFFFF' }}>去评价</Text>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      )}

      <ReviewSheet
        visible={!!active}
        allowAnonymous={isReviewAnonymousAllowed()}
        onClose={() => setActive(null)}
        onSubmit={async (rating, tags, content, isAnonymous) => {
          if (!active) return
          const r = await submitReview(active.demandId, { rating, tags, content, isAnonymous })
          setActive(null)
          setItems((prev) => prev.filter((x) => x.demandId !== active.demandId))
          Taro.showToast({
            title: r?.status === 'pending' ? '已提交，审核通过后展示' : '评价成功',
            icon: 'none'
          })
        }}
      />
    </PageLayout>
  )
}