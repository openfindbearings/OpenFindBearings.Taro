// 我的评价页（v1.0.5 评价中心）：单一入口两分类——「待评价」提交评价、「已评价」查看审核进度。
// 改动说明（2026-12-04）：合并原独立的待评价页，全部功能只保留「我的评价」一项；
//   默认页签：URL 未指定时，有待评价落「待评价」，否则落「已评价」；
//   支持 ?tab=pending|done 指定页签、?merchantId= 按商家过滤（商家详情「N 笔待评价」进入）。
import { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import LoginGuide from '../../components/LoginGuide'
import ReviewSheet from '../../components/ReviewSheet'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getMyReviews, getMyPendingReviews, submitReview, type PendingReviewItem } from '../../services/merchant'
import { isReviewEnabled, isReviewAnonymousAllowed } from '../../services/config-api'
import { formatDate } from '../../utils/format'

definePageConfig({ disableScroll: true })

const PAGE_SIZE = 20

/** 页签：待评价 / 已评价 */
type TabKey = 'pending' | 'done'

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

/** 已提交评价项 */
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
  /** 商家回复正文（v1.0.0 评价回复，无回复为 null） */
  merchantReply?: string | null
  /** 商家回复时间（UTC） */
  merchantRepliedAt?: string | null
}

/** 我的评价页（待评价 + 已评价） */
export default function MyReviewsPage() {
  const t = useTheme()
  const fs = useFs()
  const router = useRouter()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)

  const query = (router.params || {}) as Record<string, string | undefined>
  const merchantFilter = query.merchantId
  const explicitTab: TabKey | null = query.tab === 'done' ? 'done' : query.tab === 'pending' ? 'pending' : null

  const [tab, setTab] = useState<TabKey>(explicitTab || 'pending')
  // URL 明确指定页签或用户手动切换后，不再按待评价数量自动改页签
  const [tabPinned, setTabPinned] = useState(!!explicitTab)

  const [pendingItems, setPendingItems] = useState<PendingReviewItem[]>([])
  const [pendingLoaded, setPendingLoaded] = useState(false)
  const [active, setActive] = useState<PendingReviewItem | null>(null)

  const [items, setItems] = useState<MyReviewItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  /** 拉取待评价全量（用于数量角标与默认页签判定） */
  const loadPending = () => {
    if (!isLoggedIn) return Promise.resolve<PendingReviewItem[]>([])
    return getMyPendingReviews()
      .then((r) => {
        const list = r || []
        setPendingItems(list)
        return list
      })
      .catch(() => {
        setPendingItems([])
        return [] as PendingReviewItem[]
      })
      .finally(() => setPendingLoaded(true))
  }

  /** 拉取已评价（分页，append 为 true 时追加） */
  const loadDone = (targetPage: number, append: boolean) => {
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
    void loadPending().then((list) => {
      // 未指定页签时按是否有待评价落默认页签
      if (!tabPinned && list.length === 0) setTab('done')
    })
    loadDone(1, false)
  })

  /** 切换页签（手动切换后固定，不再自动跳转） */
  const switchTab = (next: TabKey) => {
    setTabPinned(true)
    setTab(next)
  }

  const handleLoadMore = () => {
    if (items.length >= total || loading) return
    loadDone(page + 1, true)
  }

  // 商家维度过滤：商家详情「你有 N 笔成交待评价」带 merchantId 进入
  const visiblePending = merchantFilter ? pendingItems.filter((it) => it.merchantId === merchantFilter) : pendingItems

  /** 页签按钮样式（选中态主色填充） */
  const tabStyle = (key: TabKey) => ({
    flex: 1,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tab === key ? t.primary : 'transparent'
  }) as const

  /** 页签文字样式 */
  const tabTextStyle = (key: TabKey) => ({
    ...fs(13),
    color: tab === key ? '#FFFFFF' : t.textSecondary
  })

  return (
    <PageLayout nav={<NavBar title='我的评价' showBack />}>
      {!isLoggedIn ? (
        <LoginGuide icon='star' text='登录后查看评价' />
      ) : (
        <>
          <View style={{ display: 'flex', flexDirection: 'row', backgroundColor: t.bgCard, borderRadius: 10, padding: 4, marginTop: 8, marginLeft: 12, marginRight: 12 }}>
            <View onClick={() => switchTab('pending')} style={tabStyle('pending')}>
              <Text style={tabTextStyle('pending')}>待评价{visiblePending.length > 0 ? `（${visiblePending.length}）` : ''}</Text>
            </View>
            <View onClick={() => switchTab('done')} style={tabStyle('done')}>
              <Text style={tabTextStyle('done')}>已评价</Text>
            </View>
          </View>

          <ScrollView scrollY style={{ flex: 1 }} onScrollToLower={handleLoadMore}>
            <View style={{ padding: 12 }}>
              {!isReviewEnabled() ? (
                <Text style={{ ...fs(13), color: t.textTertiary }}>评价功能暂未开放。</Text>
              ) : tab === 'pending' ? (
                <>
                  {pendingLoaded && visiblePending.length === 0 ? (
                    <Text style={{ ...fs(13), color: t.textTertiary }}>
                      没有待评价的成交。谈成后 30 天内可评价商家。
                    </Text>
                  ) : null}

                  {visiblePending.map((it) => (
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
                </>
              ) : (
                <>
                  {loaded && items.length === 0 ? (
                    <Text style={{ ...fs(13), color: t.textTertiary }}>还没有提交过评价。成交后可在寻货详情或本页「待评价」评价商家。</Text>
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
                        {it.merchantReply ? (
                          <View style={{ marginTop: 6, paddingLeft: 10, paddingRight: 10, paddingTop: 8, paddingBottom: 8, borderRadius: 8, backgroundColor: t.bgPage }}>
                            <Text style={{ ...fs(12, true), color: t.textSecondary }}>商家回复</Text>
                            <Text style={{ ...fs(12), color: t.textSecondary, marginTop: 4 }}>{it.merchantReply}</Text>
                          </View>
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
                </>
              )}
            </View>
          </ScrollView>
        </>
      )}

      <ReviewSheet
        visible={!!active}
        allowAnonymous={isReviewAnonymousAllowed()}
        onClose={() => setActive(null)}
        onSubmit={async (rating, tags, content, isAnonymous) => {
          if (!active) return
          const r = await submitReview(active.demandId, { rating, tags, content, isAnonymous })
          const nextPending = pendingItems.filter((x) => x.demandId !== active.demandId)
          setActive(null)
          setPendingItems(nextPending)
          Taro.showToast({
            title: r?.status === 'pending' ? '已提交，审核通过后展示' : '评价成功',
            icon: 'none'
          })
          // 新评价进入「已评价」列表（审核中），刷新第一页；待评价清空且用户未手动选页签时自动切到已评价
          loadDone(1, false)
          if (!tabPinned && nextPending.length === 0) setTab('done')
        }}
      />
    </PageLayout>
  )
}