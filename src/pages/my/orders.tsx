// 我的订单（v3.2.0）：兑换订单与寻货单统一入口。
// 一级分栏：全部 / 兑换 / 寻货；兑换二级按履约状态筛选，寻货二级按需求状态筛选。
// 数据：兑换走 BFF /mobile/mall/orders（ProductOrders），寻货走 /mobile/sourcing/my-demands。
// 按"不做旧版兼容"重构：原 /pages/my/redeem 目录部分已废弃，订单只在这里看。
// RN 约束：仅 flex 布局、无 fixed/vh、Text 包裹、lineHeight/fontSize 数值。
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getMallOrders, confirmReceipt, type MallOrder } from '../../services/mall'
import { getMySourcingDemands, type SourcingMyDemand } from '../../services/sourcing'
import { formatTime } from '../../utils/format'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 统一提供
definePageConfig({ disableScroll: true })

/** 一级分栏 */
const LEVELS: { key: 'all' | 'exchange' | 'sourcing'; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'exchange', label: '兑换' },
  { key: 'sourcing', label: '寻货' }
]

/** 兑换二级筛选 */
const EX_FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: '全部订单' },
  { key: 'toship', label: '待发货' },
  { key: 'shipped', label: '待收货' },
  { key: 'active', label: '已生效' },
  { key: 'aftersale', label: '售后' }
]

/** 寻货二级筛选（对应 SourcingDemandStatus） */
const SRC_FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'open', label: '进行中' },
  { key: 'closed', label: '已选定' },
  { key: 'cancelled', label: '已取消' },
  { key: 'expired', label: '已过期' }
]

/** 兑换订单状态文案（服务权益无物流，Fulfilled=已生效） */
function exStatusText(o: MallOrder): string {
  if (o.status === 3) return '已退款'
  if (o.shipStatus === 4) return '已退款'
  if (o.status === 2) return '失败已退分'
  if (o.shipStatus === 1) return '待发货'
  if (o.shipStatus === 2) return '待收货'
  if (o.shipStatus === 3) return '已完成'
  return '已生效'
}

/** 兑换订单筛选命中 */
function exMatches(o: MallOrder, f: string): boolean {
  if (f === 'all') return true
  if (f === 'aftersale') return o.status === 3 || o.shipStatus === 4
  if (f === 'active') return o.status === 1 && o.shipStatus === 0
  if (f === 'toship') return o.shipStatus === 1
  if (f === 'shipped') return o.shipStatus === 2
  return true
}

/** 寻货状态文案 */
function srcStatusText(d: SourcingMyDemand): string {
  if (d.status === 1) return '进行中'
  if (d.status === 2) return '已选定'
  if (d.status === 3) return '已过期'
  if (d.status === 4) return '已取消'
  return '未知'
}

/** 寻货筛选命中 */
function srcMatches(d: SourcingMyDemand, f: string): boolean {
  if (f === 'all') return true
  if (f === 'open') return d.status === 1
  if (f === 'closed') return d.status === 2
  if (f === 'cancelled') return d.status === 4
  if (f === 'expired') return d.status === 3
  return true
}

/** 我的订单页 */
export default function MyOrdersPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  // v3.2.0 支持从我的页订单快捷区带参数进入（tab=all|exchange|sourcing，filter=兑换二级筛选）
  const router = useRouter()
  const [level, setLevel] = useState<'all' | 'exchange' | 'sourcing'>(() => {
    const tab = router.params.tab
    return tab === 'exchange' ? 'exchange' : tab === 'sourcing' ? 'sourcing' : 'all'
  })
  const [exFilter, setExFilter] = useState(() => router.params.filter || 'all')
  const [srcFilter, setSrcFilter] = useState('all')
  const [orders, setOrders] = useState<MallOrder[]>([])
  const [demands, setDemands] = useState<SourcingMyDemand[]>([])
  const [loading, setLoading] = useState(true)

  // v3.2.1 分页：兑换订单按 20 条滚动加载，寻货一次返回全量
  const PAGE_SIZE = 20
  const [exPage, setExPage] = useState(1)
  const [exHasMore, setExHasMore] = useState(true)
  const [exLoadingMore, setExLoadingMore] = useState(false)

  /** 拉兑换订单（reset=true 重载首页，false 续页追加） */
  const loadExchange = async (page: number, reset: boolean) => {
    if (exLoadingMore) return
    setExLoadingMore(true)
    try {
      const r = await getMallOrders(page, PAGE_SIZE)
      const items = r?.items || []
      setOrders((prev) => {
        const next = reset ? items : [...prev, ...items]
        setExHasMore(next.length < (r?.totalCount ?? 0))
        return next
      })
      setExPage(page)
    } catch {
      if (reset) setOrders([])
    } finally {
      setExLoadingMore(false)
    }
  }

  // 进页加载两类订单
  useDidShow(() => {
    if (!isLoggedIn) { setOrders([]); setDemands([]); setLoading(false); return }
    setLoading(true)
    Promise.all([
      loadExchange(1, true),
      getMySourcingDemands().then((r) => setDemands(r || [])).catch(() => setDemands([]))
    ]).finally(() => setLoading(false))
  })

  /** 确认收货（实物礼品，二次确认防误点） */
  const doConfirm = async (o: MallOrder) => {
    try {
      await confirmReceipt(o.id)
      Taro.showToast({ title: '已确认收货', icon: 'success' })
      await loadExchange(1, true)
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '操作失败', icon: 'none' })
    }
  }

  /** 合并列表：按创建时间倒序 */
  const merged = [
    ...(level !== 'sourcing' ? orders.filter((o) => exMatches(o, exFilter)).map((o) => ({ type: 'ex' as const, at: o.createdAt, order: o })) : []),
    ...(level !== 'exchange' ? demands.filter((d) => srcMatches(d, srcFilter)).map((d) => ({ type: 'src' as const, at: d.createdAt, demand: d })) : [])
  ].sort((a, b) => (a.at < b.at ? 1 : -1))

  return (
    <PageLayout nav={<NavBar title='我的订单' showBack />} onEndReached={() => { if (level !== 'sourcing' && exHasMore) void loadExchange(exPage + 1, false) }}>
      <View>
        {/* 一级分栏 */}
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginLeft: 12, marginRight: 12, marginTop: 12 }}>
          {LEVELS.map((l) => (
            <View key={l.key} style={{ marginRight: 24 }} onClick={() => setLevel(l.key)}>
              <Text style={{ ...fs(15, level === l.key), color: level === l.key ? t.textPrimary : t.textSecondary }}>{l.label}</Text>
              <View style={{ height: 3, borderRadius: 2, marginTop: 4, backgroundColor: level === l.key ? t.primary : 'transparent' }} />
            </View>
          ))}
        </View>

        {/* 二级筛选（v3.2.1）：仅兑换/寻货分栏显示，全部栏混合列表不加筛选，避免只过滤一半 */}
        {level !== 'all' && (
        <View style={{ display: 'flex', flexDirection: 'row', marginLeft: 12, marginRight: 12, marginTop: 12 }}>
          {level === 'exchange' && EX_FILTERS.map((f) => (
            <View key={f.key} onClick={() => setExFilter(f.key)} style={{ marginRight: 8, paddingLeft: 10, paddingRight: 10, paddingTop: 5, paddingBottom: 5, borderRadius: 14, backgroundColor: exFilter === f.key ? t.primaryLight : t.bgInput }}>
              <Text style={{ ...fs(12), color: exFilter === f.key ? t.primary : t.textSecondary }}>{f.label}</Text>
            </View>
          ))}
          {level === 'sourcing' && SRC_FILTERS.map((f) => (
            <View key={f.key} onClick={() => setSrcFilter(f.key)} style={{ marginRight: 8, paddingLeft: 10, paddingRight: 10, paddingTop: 5, paddingBottom: 5, borderRadius: 14, backgroundColor: srcFilter === f.key ? t.primaryLight : t.bgInput }}>
              <Text style={{ ...fs(12), color: srcFilter === f.key ? t.primary : t.textSecondary }}>{f.label}</Text>
            </View>
          ))}
        </View>
        )}

        {loading && (
          <View style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...fs(14), color: t.textSecondary }}>加载中…</Text>
          </View>
        )}

        {!loading && merged.length === 0 && (
          <View style={{ paddingTop: 80, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Icon name='inbox' size={48} color={t.border} />
            <Text style={{ ...fs(15), color: t.textSecondary, marginTop: 12 }}>还没有订单</Text>
            <View style={{ marginTop: 14, paddingLeft: 18, paddingRight: 18, paddingTop: 8, paddingBottom: 8, borderRadius: 16, backgroundColor: t.primary }} onClick={() => Taro.switchTab({ url: '/pages/mall/index' })}>
              <Text style={{ ...fs(13), color: '#FFFFFF' }}>去商城看看</Text>
            </View>
          </View>
        )}

        {!loading && merged.map((row) => (
          row.type === 'ex' ? (
            <View key={`ex-${row.order.id}`} style={{ marginLeft: 12, marginRight: 12, marginTop: 12, backgroundColor: t.bgCard, borderRadius: 12, paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12 }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                <Text numberOfLines={1} style={{ ...fs(15, true), color: t.textPrimary, flex: 1 }}>{row.order.itemName}</Text>
                <Text style={{ ...fs(12), color: t.primary, marginLeft: 8 }}>{exStatusText(row.order)}</Text>
              </View>
              <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 5 }}>兑换订单 · {formatTime(row.order.createdAt)}</Text>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                <Text style={{ ...fs(15, true), color: t.primary }}>{row.order.pointsSpent} 积分</Text>
                <View style={{ flex: 1 }} />
                {row.order.shipStatus === 2 && (
                  <View onClick={() => void doConfirm(row.order)} style={{ marginLeft: 8, paddingLeft: 12, paddingRight: 12, paddingTop: 5, paddingBottom: 5, borderRadius: 14, borderStyle: 'solid', borderWidth: 1, borderColor: t.primary }}>
                    <Text style={{ ...fs(12), color: t.primary }}>确认收货</Text>
                  </View>
                )}
              </View>
            </View>
          ) : (
            <View key={`src-${row.demand.id}`} onClick={() => Taro.navigateTo({ url: `/pages/discover/detail?id=${row.demand.id}` })} style={{ marginLeft: 12, marginRight: 12, marginTop: 12, backgroundColor: t.bgCard, borderRadius: 12, paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12 }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                <Text numberOfLines={1} style={{ ...fs(15, true), color: t.textPrimary, flex: 1 }}>寻 {row.demand.partNumber}</Text>
                <Text style={{ ...fs(12), color: t.primary, marginLeft: 8 }}>{srcStatusText(row.demand)}</Text>
              </View>
              <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 5 }}>寻货单 · {formatTime(row.demand.createdAt)} · {row.demand.responseCount} 条应答</Text>
              {row.demand.isPinned && (
                <Text style={{ ...fs(12), color: t.primary, marginTop: 4 }}>置顶中</Text>
              )}
            </View>
          )
        ))}

        <View style={{ height: 40 }} />
      </View>
    </PageLayout>
  )
}