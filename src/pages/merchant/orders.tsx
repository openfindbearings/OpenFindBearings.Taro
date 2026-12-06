// 商家订单（v3.2.0）：用户兑换本商家实物礼品的履约订单。
// 分栏：待发货 / 已发货 / 已完成 / 售后；待发货可填物流单号发货。
// 数据：BFF /mobile/merchant/gift-orders（X-Merchant-Id 上下文），发货 /{id}/ship。
// RN 约束：仅 flex 布局、无 fixed/vh、Text 包裹、lineHeight/fontSize 数值。
import { useState } from 'react'
import { View, Text, Input } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getGiftOrders, shipGiftOrder, SHIP_STATUS, type GiftOrder } from '../../services/gifts'
import { formatTime } from '../../utils/format'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 统一提供
definePageConfig({ disableScroll: true })

/** 订单分栏（shipStatus：1=待发货 / 2=已发货 / 3=已收货 / 4=已退款） */
const TABS: { key: number; label: string }[] = [
  { key: SHIP_STATUS.PENDING, label: '待发货' },
  { key: SHIP_STATUS.SHIPPED, label: '已发货' },
  { key: 3, label: '已完成' },
  { key: 4, label: '售后' }
]

/** 商家订单页 */
export default function MerchantOrdersPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [tab, setTab] = useState<number>(SHIP_STATUS.PENDING)
  const [orders, setOrders] = useState<GiftOrder[]>([])
  const [loading, setLoading] = useState(true)
  // 发货输入（一次只操作一单）
  const [shipFor, setShipFor] = useState<string | null>(null)
  const [tracking, setTracking] = useState('')

  /** 拉取当前分栏订单 */
  const load = (status: number) => {
    setLoading(true)
    getGiftOrders(status, 1, 50)
      .then((r) => setOrders((r as { items?: GiftOrder[] } | null)?.items || []))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false))
  }

  useDidShow(() => {
    if (!isLoggedIn) { setOrders([]); setLoading(false); return }
    load(tab)
  })

  /** 切换分栏 */
  const switchTab = (v: number) => { setTab(v); load(v) }

  /** 提交发货（物流单号必填） */
  const doShip = async (o: GiftOrder) => {
    if (!tracking.trim()) {
      Taro.showToast({ title: '请填写物流单号', icon: 'none' })
      return
    }
    try {
      await shipGiftOrder(o.id, tracking.trim())
      Taro.showToast({ title: '已发货', icon: 'success' })
      setShipFor(null)
      setTracking('')
      load(tab)
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '发货失败', icon: 'none' })
    }
  }

  return (
    <PageLayout nav={<NavBar title='我的订单' showBack />}>
      <View>
        {/* 分栏 */}
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginLeft: 12, marginRight: 12, marginTop: 12 }}>
          {TABS.map((x) => (
            <View key={x.key} style={{ marginRight: 22 }} onClick={() => switchTab(x.key)}>
              <Text style={{ ...fs(14, tab === x.key), color: tab === x.key ? t.textPrimary : t.textSecondary }}>{x.label}</Text>
              <View style={{ height: 3, borderRadius: 2, marginTop: 4, backgroundColor: tab === x.key ? t.primary : 'transparent' }} />
            </View>
          ))}
        </View>

        {loading && (
          <View style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...fs(14), color: t.textSecondary }}>加载中…</Text>
          </View>
        )}

        {!loading && orders.length === 0 && (
          <View style={{ paddingTop: 80, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Icon name='inbox' size={48} color={t.border} />
            <Text style={{ ...fs(15), color: t.textSecondary, marginTop: 12 }}>暂无订单</Text>
          </View>
        )}

        {!loading && orders.map((o) => (
          <View key={o.id} style={{ marginLeft: 12, marginRight: 12, marginTop: 12, backgroundColor: t.bgCard, borderRadius: 12, paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12 }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
              <Text numberOfLines={1} style={{ ...fs(15, true), color: t.textPrimary, flex: 1 }}>{o.itemName}</Text>
              <Text style={{ ...fs(12), color: t.primary, marginLeft: 8 }}>{o.shipStatus === 1 ? '待发货' : o.shipStatus === 2 ? '已发货' : o.shipStatus === 3 ? '已完成' : '售后'}</Text>
            </View>
            <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 5 }}>{formatTime(o.createdAt)} · {o.pointsSpent} 积分</Text>
            <Text style={{ ...fs(12), color: t.textSecondary, marginTop: 5 }}>{o.receiverName} {o.receiverPhone}</Text>
            <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 3 }}>{o.receiverAddress}</Text>
            {o.shipTracking ? (
              <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 3 }}>物流单号：{o.shipTracking}</Text>
            ) : null}

            {o.shipStatus === 1 && (
              shipFor === o.id ? (
                <View style={{ marginTop: 10 }}>
                  <Input
                    style={{ ...fs(14), color: t.textPrimary, backgroundColor: t.bgInput, borderRadius: 10, paddingLeft: 12, paddingRight: 12, paddingTop: 9, paddingBottom: 9 }}
                    placeholder='填写物流单号'
                    placeholderTextColor={t.textTertiary}
                    value={tracking}
                    onInput={(e: any) => setTracking(e.detail.value)}
                  />
                  <View style={{ display: 'flex', flexDirection: 'row', marginTop: 8 }}>
                    <View style={{ flex: 1, marginRight: 8, borderRadius: 14, paddingTop: 8, paddingBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', borderStyle: 'solid', borderWidth: 1, borderColor: t.border }} onClick={() => { setShipFor(null); setTracking('') }}>
                      <Text style={{ ...fs(13), color: t.textSecondary }}>取消</Text>
                    </View>
                    <View style={{ flex: 1, borderRadius: 14, paddingTop: 8, paddingBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: t.primary }} onClick={() => void doShip(o)}>
                      <Text style={{ ...fs(13), color: '#FFFFFF' }}>确认发货</Text>
                    </View>
                  </View>
                </View>
              ) : (
                <View style={{ marginTop: 10, alignSelf: 'flex-start', paddingLeft: 14, paddingRight: 14, paddingTop: 6, paddingBottom: 6, borderRadius: 14, backgroundColor: t.primary }} onClick={() => { setShipFor(o.id); setTracking('') }}>
                  <Text style={{ ...fs(13), color: '#FFFFFF' }}>发货</Text>
                </View>
              )
            )}
          </View>
        ))}

        <View style={{ height: 40 }} />
      </View>
    </PageLayout>
  )
}