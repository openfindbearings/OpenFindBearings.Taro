// 我的权益（v3.3.0 卡券包）：权益卡与兑换记录两个一级分栏。
// 权益卡：已购权益卡（置顶卡等），分「生效中 / 已过期」，状态由服务端按 EndAt 惰性判定。
// 兑换记录：积分兑换服务权益的记录（即时生效，无物流）。
// 原则：有物流履约的实物交易订单归「我的订单」（交易服务），不在本页出现。
// 数据：权益卡走 BFF /mobile/me/benefits（UserBenefits），兑换记录走 BFF /mobile/mall/orders。
// RN 约束：仅 flex 布局、无 fixed/vh、Text 包裹、lineHeight/fontSize 数值。
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getMyBenefits, remainDays, type MyBenefit } from '../../services/benefit'
import { getMallOrders, type MallOrder } from '../../services/mall'
import { formatTime } from '../../utils/format'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 统一提供
definePageConfig({ disableScroll: true })

/** 一级分栏：权益卡 / 兑换记录 */
const LEVELS: { key: 'cards' | 'records'; label: string }[] = [
  { key: 'cards', label: '权益卡' },
  { key: 'records', label: '兑换记录' }
]

/** 兑换记录状态筛选（服务权益即时生效，无物流态） */
const RECORD_FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'active', label: '已生效' },
  { key: 'refunded', label: '已退款' },
  { key: 'failed', label: '失败已退分' }
]

/** 兑换记录状态文案（正常路径兑换成功即生效，Pending 仅瞬时存在） */
function recordStatusText(o: MallOrder): string {
  if (o.status === 3) return '已退款'
  if (o.status === 2) return '失败已退分'
  if (o.status === 1) return '已生效'
  return '处理中'
}

/** 兑换记录筛选命中 */
function recordMatches(o: MallOrder, f: string): boolean {
  if (f === 'all') return true
  if (f === 'active') return o.status === 1
  if (f === 'refunded') return o.status === 3
  if (f === 'failed') return o.status === 2
  return true
}

/** 我的权益页 */
export default function MyRightsPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  // 一级分栏与各自筛选态
  const [level, setLevel] = useState<'cards' | 'records'>('cards')
  const [cardTab, setCardTab] = useState<1 | 3>(1)
  const [recordFilter, setRecordFilter] = useState('all')
  const [cards, setCards] = useState<MyBenefit[]>([])
  const [records, setRecords] = useState<MallOrder[]>([])
  const [loading, setLoading] = useState(true)
  // 两个分栏共用一套分页游标（切换分栏时重置）
  const PAGE_SIZE = 20
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)

  /** 拉取权益卡（reset=true 重载首页，false 续页追加） */
  const loadCards = async (status: 1 | 3, p: number, reset: boolean) => {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      const r = await getMyBenefits({ status, page: p, pageSize: PAGE_SIZE })
      const list = r?.items || []
      setCards((prev) => {
        const next = reset ? list : [...prev, ...list]
        setHasMore(next.length < (r?.totalCount ?? 0))
        return next
      })
      setPage(p)
    } catch {
      if (reset) setCards([])
    } finally {
      setLoadingMore(false)
    }
  }

  /** 拉取兑换记录（reset=true 重载首页，false 续页追加） */
  const loadRecords = async (p: number, reset: boolean) => {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      const r = await getMallOrders(p, PAGE_SIZE)
      const list = r?.items || []
      setRecords((prev) => {
        const next = reset ? list : [...prev, ...list]
        setHasMore(next.length < (r?.totalCount ?? 0))
        return next
      })
      setPage(p)
    } catch {
      if (reset) setRecords([])
    } finally {
      setLoadingMore(false)
    }
  }

  /** 按当前分栏加载第一页 */
  const loadCurrent = (l: 'cards' | 'records', status: 1 | 3) => {
    setLoading(true)
    const task = l === 'cards' ? loadCards(status, 1, true) : loadRecords(1, true)
    void task.finally(() => setLoading(false))
  }

  // 进页加载当前分栏
  useDidShow(() => {
    if (!isLoggedIn) { setCards([]); setRecords([]); setLoading(false); return }
    loadCurrent(level, cardTab)
  })

  /** 切换一级分栏：重置分页与列表 */
  const switchLevel = (l: 'cards' | 'records') => {
    if (l === level) return
    setLevel(l)
    setPage(1)
    setHasMore(true)
    if (l === 'cards') setCards([])
    else setRecords([])
    if (!isLoggedIn) { setLoading(false); return }
    loadCurrent(l, cardTab)
  }

  /** 切换权益卡状态分栏 */
  const switchCardTab = (v: 1 | 3) => {
    setCardTab(v)
    setPage(1)
    setHasMore(true)
    if (!isLoggedIn) return
    setLoading(true)
    void loadCards(v, 1, true).finally(() => setLoading(false))
  }

  /** 滚动到底：权益卡续页 / 兑换记录续页 */
  const loadMore = () => {
    if (!hasMore || loadingMore) return
    if (level === 'cards') void loadCards(cardTab, page + 1, false)
    else void loadRecords(page + 1, false)
  }

  const shownRecords = records.filter((o) => recordMatches(o, recordFilter))

  return (
    <PageLayout nav={<NavBar title='我的权益' showBack />} onEndReached={loadMore}>
      <View>
        {/* 一级分栏：权益卡 / 兑换记录 */}
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginLeft: 12, marginRight: 12, marginTop: 12 }}>
          {LEVELS.map((x) => (
            <View key={x.key} style={{ marginRight: 24 }} onClick={() => switchLevel(x.key)}>
              <Text style={{ ...fs(15, level === x.key), color: level === x.key ? t.textPrimary : t.textSecondary }}>{x.label}</Text>
              <View style={{ height: 3, borderRadius: 2, marginTop: 4, backgroundColor: level === x.key ? t.primary : 'transparent' }} />
            </View>
          ))}
        </View>

        {/* 权益卡：生效中 / 已过期 */}
        {level === 'cards' && (
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginLeft: 12, marginRight: 12, marginTop: 10 }}>
            {[{ v: 1 as const, label: '生效中' }, { v: 3 as const, label: '已过期' }].map((x) => (
              <View key={x.v} style={{ marginRight: 16, paddingLeft: 10, paddingRight: 10, paddingTop: 5, paddingBottom: 5, borderRadius: 14, backgroundColor: cardTab === x.v ? t.primaryLight : t.bgInput }} onClick={() => switchCardTab(x.v)}>
                <Text style={{ ...fs(12), color: cardTab === x.v ? t.primary : t.textSecondary }}>{x.label}</Text>
              </View>
            ))}
          </View>
        )}

        {/* 兑换记录：状态筛选 */}
        {level === 'records' && (
          <View style={{ display: 'flex', flexDirection: 'row', marginLeft: 12, marginRight: 12, marginTop: 10 }}>
            {RECORD_FILTERS.map((f) => (
              <View key={f.key} onClick={() => setRecordFilter(f.key)} style={{ marginRight: 8, paddingLeft: 10, paddingRight: 10, paddingTop: 5, paddingBottom: 5, borderRadius: 14, backgroundColor: recordFilter === f.key ? t.primaryLight : t.bgInput }}>
                <Text style={{ ...fs(12), color: recordFilter === f.key ? t.primary : t.textSecondary }}>{f.label}</Text>
              </View>
            ))}
          </View>
        )}

        {loading && (
          <View style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...fs(14), color: t.textSecondary }}>加载中…</Text>
          </View>
        )}

        {/* 权益卡列表 */}
        {!loading && level === 'cards' && cards.length === 0 && (
          <View style={{ paddingTop: 80, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Icon name='gift' size={48} color={t.border} />
            <Text style={{ ...fs(15), color: t.textSecondary, marginTop: 12 }}>{cardTab === 1 ? '暂无生效中的权益' : '暂无已过期权益'}</Text>
            {cardTab === 1 && (
              <View style={{ marginTop: 14, paddingLeft: 18, paddingRight: 18, paddingTop: 8, paddingBottom: 8, borderRadius: 16, backgroundColor: t.primary }} onClick={() => Taro.switchTab({ url: '/pages/mall/index' })}>
                <Text style={{ ...fs(13), color: '#FFFFFF' }}>去商城看看</Text>
              </View>
            )}
          </View>
        )}

        {!loading && level === 'cards' && cards.map((b) => {
          const days = remainDays(b.endAt)
          const expired = b.status === 3 || days === 0
          return (
            <View key={b.id} style={{ marginLeft: 12, marginRight: 12, marginTop: 12, backgroundColor: t.bgCard, borderRadius: 12, overflow: 'hidden' }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12, backgroundColor: expired ? t.bgInput : t.primaryLight }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.bgCard, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name='award' size={19} color={expired ? t.textTertiary : t.primary} />
                </View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text numberOfLines={1} style={{ ...fs(15, true), color: t.textPrimary }}>{b.name}</Text>
                  <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 3 }}>权益卡</Text>
                </View>
                <Text style={{ ...fs(12), color: expired ? t.textTertiary : t.primary }}>{expired ? '已过期' : `剩 ${days} 天`}</Text>
              </View>
              <View style={{ paddingLeft: 14, paddingRight: 14, paddingTop: 10, paddingBottom: 10 }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ ...fs(12), color: t.textTertiary, width: 64 }}>生效时间</Text>
                  <Text style={{ ...fs(12), color: t.textSecondary }}>{b.startAt ? formatTime(b.startAt) : '-'}</Text>
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 5 }}>
                  <Text style={{ ...fs(12), color: t.textTertiary, width: 64 }}>到期时间</Text>
                  <Text style={{ ...fs(12), color: t.textSecondary }}>{b.endAt ? formatTime(b.endAt) : '长期有效'}</Text>
                </View>
              </View>
            </View>
          )
        })}

        {/* 兑换记录列表 */}
        {!loading && level === 'records' && shownRecords.length === 0 && (
          <View style={{ paddingTop: 80, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Icon name='inbox' size={48} color={t.border} />
            <Text style={{ ...fs(15), color: t.textSecondary, marginTop: 12 }}>暂无兑换记录</Text>
            <View style={{ marginTop: 14, paddingLeft: 18, paddingRight: 18, paddingTop: 8, paddingBottom: 8, borderRadius: 16, backgroundColor: t.primary }} onClick={() => Taro.switchTab({ url: '/pages/mall/index' })}>
              <Text style={{ ...fs(13), color: '#FFFFFF' }}>去商城看看</Text>
            </View>
          </View>
        )}

        {!loading && level === 'records' && shownRecords.map((o) => (
          <View key={o.id} style={{ marginLeft: 12, marginRight: 12, marginTop: 12, backgroundColor: t.bgCard, borderRadius: 12, paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12 }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
              <Text numberOfLines={1} style={{ ...fs(15, true), color: t.textPrimary, flex: 1 }}>{o.itemName}</Text>
              <Text style={{ ...fs(12), color: o.status === 1 ? t.primary : t.textTertiary, marginLeft: 8 }}>{recordStatusText(o)}</Text>
            </View>
            <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 5 }}>兑换记录 · {formatTime(o.createdAt)}</Text>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
              <Text style={{ ...fs(15, true), color: t.primary }}>{o.pointsSpent} 积分</Text>
              <View style={{ flex: 1 }} />
            </View>
          </View>
        ))}

        <View style={{ height: 40 }} />
      </View>
    </PageLayout>
  )
}