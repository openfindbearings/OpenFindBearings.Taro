// 我的评价页（v1.0.0 评价系统）：我提交的评价与审核进度。
// 展示状态（待审/已发布/已驳回/已隐藏）与驳回原因，帮助用户理解为何未展示。
import { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import { useDidShow } from '@tarojs/taro'
import NavBar from '../../components/NavBar'
import PageLayout from '../../platforms/PageLayout'
import LoginGuide from '../../components/LoginGuide'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getMyReviews } from '../../services/merchant'

definePageConfig({ disableScroll: true })

/** 评价状态文案与配色 */
function statusMeta(status: number): { text: string; color: string } {
  switch (status) {
    case 1: return { text: '审核中', color: '#F59E0B' }
    case 2: return { text: '已发布', color: '#10B981' }
    case 3: return { text: '已驳回', color: '#EF4444' }
    case 4: return { text: '已隐藏', color: '#6B7280' }
    case 5: return { text: '已删除', color: '#6B7280' }
    default: return { text: '-', color: '#6B7280' }
  }
}

/** 我的评价页 */
export default function MyReviewsPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [items, setItems] = useState<Array<{
    id: string
    merchantName?: string | null
    rating: number
    tags: string[]
    content?: string | null
    status: number
    rejectReason?: string | null
    createdAt: string
  }>>([])
  const [loaded, setLoaded] = useState(false)

  useDidShow(() => {
    if (!isLoggedIn) return
    getMyReviews(1, 50)
      .then((r) => setItems(r?.items || []))
      .catch(() => setItems([]))
      .finally(() => setLoaded(true))
  })

  return (
    <PageLayout nav={<NavBar title='我的评价' showBack />}>
      {!isLoggedIn ? (
        <LoginGuide title='登录后查看我提交的评价' />
      ) : (
        <ScrollView scrollY style={{ flex: 1 }}>
          <View style={{ padding: 12 }}>
            {loaded && items.length === 0 && (
              <Text style={{ ...fs(13), color: t.textTertiary }}>还没有提交过评价。成交后可在寻货详情里评价商家。</Text>
            )}
            {items.map((it) => {
              const meta = statusMeta(it.status)
              return (
                <View key={it.id} style={{ backgroundColor: t.bgCard, borderRadius: 12, padding: 12, marginBottom: 10 }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ ...fs(14), color: t.textPrimary, flexShrink: 1 }} numberOfLines={1}>
                      {it.merchantName || '商家'}
                    </Text>
                    <Text style={{ ...fs(12), color: meta.color, marginLeft: 8 }}>{meta.text}</Text>
                  </View>
                  <Text style={{ ...fs(14), color: '#F59E0B', marginTop: 6 }}>
                    {'★'.repeat(it.rating)}{'☆'.repeat(5 - it.rating)}
                  </Text>
                  {it.tags?.length ? (
                    <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 4 }}>{it.tags.join(' · ')}</Text>
                  ) : null}
                  {it.content ? (
                    <Text style={{ ...fs(13), color: t.textSecondary, marginTop: 6 }}>{it.content}</Text>
                  ) : null}
                  {it.status === 3 && it.rejectReason ? (
                    <Text style={{ ...fs(12), color: '#EF4444', marginTop: 6 }}>驳回原因：{it.rejectReason}</Text>
                  ) : null}
                  <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 8 }}>{it.createdAt?.slice(0, 10)}</Text>
                </View>
              )
            })}
          </View>
        </ScrollView>
      )}
    </PageLayout>
  )
}