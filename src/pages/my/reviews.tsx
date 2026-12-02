// 我的评价页（v1.0.1）：我提交的评价与审核进度。
// 展示状态（待审/已发布/已驳回/已隐藏）与驳回原因；支持分页加载，并提供待评价入口。
import { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import NavBar from '../../components/NavBar'
import PageLayout from '../../platforms/PageLayout'
import LoginGuide from '../../components/LoginGuide'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getMyReviews } from '../../services/merchant'
import { isReviewEnabled } from '../../services/config-api'
import { formatDate } from '../../utils/format'

definePageConfig({ disableScroll: true })

const PAGE_SIZE = 20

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

/** 我的评价项 */
interface MyReviewItem {
  id: string
  merchantName?: string | null
  rating: number
  tags: string[]
  content?: string | null
  status: number
  rejectReason?: string | null
  publishedAt?: string | null
  createdAt: string
}

/** 我的评价页 */
export default function MyReviewsPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [items, setItems] = useState<MyReviewItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = (targetPage: number, append: boolean) => {
    if (!isLoggedIn || loading) return
    setLoading(true)
    getMyReviews(targetPage, PAGE_SIZE)
      .then((r) => {
        setTotal(r?.total || 0)
        setItems((prev) => (append ? [...prev, ...(r?.items || [])] : r?.items || []))
        setPage(targetPage)
      })
      .catch(() => {
        if (!append) setItems([])
      })
      .finally(() => {
        setLoading(false)
        setLoaded(true)
      })
  }

  useDidShow(() => {
    if (!isLoggedIn) return
    load(1, false)
  })

  const handleLoadMore = () => {
    if (items.length >= total || loading) return
    load(page + 1, true)
  }

  return (
    <PageLayout nav={<NavBar title='我的评价' showBack />}>
      {!isLoggedIn ? (
        <LoginGuide icon='star' text='登录后查看我提交的评价' />
      ) : (
        <ScrollView scrollY style={{ flex: 1 }} onScrollToLower={handleLoadMore}>
          <View style={{ padding: 12 }}>
            {isReviewEnabled() ? (
              <View
                onClick={() => Taro.navigateTo({ url: '/pages/my/pending-reviews' })}
                style={{ height: 38, borderRadius: 19, backgroundColor: t.bgCard, alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}
              >
                <Text style={{ ...fs(13), color: t.primary }}>去评价待评价的成交</Text>
              </View>
            ) : (
              <Text style={{ ...fs(13), color: t.textTertiary }}>评价功能暂未开放。</Text>
            )}

            {loaded && items.length === 0 && isReviewEnabled() ? (
              <Text style={{ ...fs(13), color: t.textTertiary }}>还没有提交过评价。成交后可在寻货详情或待评价页评价商家。</Text>
            ) : null}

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
                  {/* 改动说明（v1.0.1）：原实现直接截 UTC 字符串日期，晚于本地 16 点会显示成前一天 */}
                  <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 8 }}>{formatDate(it.publishedAt || it.createdAt)}</Text>
                </View>
              )
            })}

            {items.length > 0 && items.length < total ? (
              <View
                onClick={handleLoadMore}
                style={{ height: 34, borderRadius: 17, backgroundColor: t.bgCard, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ ...fs(12), color: t.textSecondary }}>{loading ? '加载中…' : '加载更多'}</Text>
              </View>
            ) : null}
            {items.length > 0 && items.length >= total ? (
              <Text style={{ ...fs(12), color: t.textTertiary, textAlign: 'center' }}>没有更多了</Text>
            ) : null}
          </View>
        </ScrollView>
      )}
    </PageLayout>
  )
}