// 我的权益（v3.2.0 卡券包）：已购权益卡（置顶卡等）。
// 分栏：生效中 / 已过期；卡片显示名称、生效区间与剩余天数。
// 数据：BFF /mobile/me/benefits（UserBenefits），状态由服务端按 EndAt 惰性判定。
// 当前只展示已持有权益卡；状态由服务端按 EndAt 惰性判定。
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
import { formatTime } from '../../utils/format'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 统一提供
definePageConfig({ disableScroll: true })

/** 我的权益页 */
export default function MyRightsPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [tab, setTab] = useState<1 | 3>(1)
  const [items, setItems] = useState<MyBenefit[]>([])
  const [loading, setLoading] = useState(true)
  // v3.2.1 分页：权益卡按 20 条滚动加载
  const PAGE_SIZE = 20
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)

  /** 拉取权益（reset=true 重载首页，false 续页追加） */
  const loadBenefits = async (status: 1 | 3, p: number, reset: boolean) => {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      const r = await getMyBenefits({ status, page: p, pageSize: PAGE_SIZE })
      const list = r?.items || []
      setItems((prev) => {
        const next = reset ? list : [...prev, ...list]
        setHasMore(next.length < (r?.totalCount ?? 0))
        return next
      })
      setPage(p)
    } catch {
      if (reset) setItems([])
    } finally {
      setLoadingMore(false)
    }
  }

  // 进页与切换分栏加载
  useDidShow(() => {
    if (!isLoggedIn) { setItems([]); setLoading(false); return }
    setLoading(true)
    void loadBenefits(tab, 1, true).finally(() => setLoading(false))
  })

  /** 切换分栏后重新拉取 */
  const switchTab = (v: 1 | 3) => {
    setTab(v)
    setLoading(true)
    void loadBenefits(v, 1, true).finally(() => setLoading(false))
  }

  return (
    <PageLayout nav={<NavBar title='我的权益' showBack />} onEndReached={() => { if (hasMore) void loadBenefits(tab, page + 1, false) }}>
      <View>
        {/* 分栏：生效中 / 已过期 */}
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginLeft: 12, marginRight: 12, marginTop: 12 }}>
          {[{ v: 1 as const, label: '生效中' }, { v: 3 as const, label: '已过期' }].map((x) => (
            <View key={x.v} style={{ marginRight: 24 }} onClick={() => switchTab(x.v)}>
              <Text style={{ ...fs(15, tab === x.v), color: tab === x.v ? t.textPrimary : t.textSecondary }}>{x.label}</Text>
              <View style={{ height: 3, borderRadius: 2, marginTop: 4, backgroundColor: tab === x.v ? t.primary : 'transparent' }} />
            </View>
          ))}
        </View>

        {loading && (
          <View style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...fs(14), color: t.textSecondary }}>加载中…</Text>
          </View>
        )}

        {!loading && items.length === 0 && (
          <View style={{ paddingTop: 80, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Icon name='gift' size={48} color={t.border} />
            <Text style={{ ...fs(15), color: t.textSecondary, marginTop: 12 }}>{tab === 1 ? '暂无生效中的权益' : '暂无已过期权益'}</Text>
            {tab === 1 && (
              <View style={{ marginTop: 14, paddingLeft: 18, paddingRight: 18, paddingTop: 8, paddingBottom: 8, borderRadius: 16, backgroundColor: t.primary }} onClick={() => Taro.switchTab({ url: '/pages/mall/index' })}>
                <Text style={{ ...fs(13), color: '#FFFFFF' }}>去商城看看</Text>
              </View>
            )}
          </View>
        )}

        {!loading && items.map((b) => {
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

        <View style={{ height: 40 }} />
      </View>
    </PageLayout>
  )
}