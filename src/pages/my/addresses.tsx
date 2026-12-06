// 收货地址列表（v3.3.0）：默认地址置顶，可编辑、删除、设默认；底部新增按钮。
// 入口：我的 → 全部功能 → 收货地址；兑换地址面板「管理收货地址」。
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { listAddresses, removeAddress, setDefaultAddress, type UserAddress } from '../../services/address'
import { showConfirmDialog } from '../../components/ConfirmDialog'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 统一提供
definePageConfig({ disableScroll: true })

/** 收货地址列表页 */
export default function MyAddressesPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [items, setItems] = useState<UserAddress[]>([])
  const [loading, setLoading] = useState(true)

  /** 拉取地址列表 */
  const load = () => {
    setLoading(true)
    listAddresses()
      .then((r) => setItems(r || []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false))
  }

  useDidShow(() => {
    if (!isLoggedIn) { setItems([]); setLoading(false); return }
    load()
  })

  /** 新增/编辑 */
  const goEdit = (id?: string) => {
    Taro.navigateTo({ url: id ? `/pages/my/address-edit?id=${id}` : '/pages/my/address-edit' })
  }

  /** 设为默认 */
  const doSetDefault = async (a: UserAddress) => {
    try {
      await setDefaultAddress(a.id)
      Taro.showToast({ title: '已设为默认', icon: 'success' })
      load()
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '设置失败', icon: 'none' })
    }
  }

  /** 删除（二次确认） */
  const doRemove = async (a: UserAddress) => {
    const ok = await showConfirmDialog({ title: '删除地址', content: `确定删除「${a.receiverName} ${a.phone}」这条地址吗？` })
    if (!ok) return
    try {
      await removeAddress(a.id)
      Taro.showToast({ title: '已删除', icon: 'success' })
      load()
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '删除失败', icon: 'none' })
    }
  }

  return (
    <PageLayout nav={<NavBar title='收货地址' showBack />}>
      <View>
        {loading && (
          <View style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...fs(14), color: t.textSecondary }}>加载中…</Text>
          </View>
        )}

        {!loading && items.length === 0 && (
          <View style={{ paddingTop: 80, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Icon name='map-pin' size={48} color={t.border} />
            <Text style={{ ...fs(15), color: t.textSecondary, marginTop: 12 }}>还没有收货地址</Text>
            <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 6 }}>兑换实物礼品时需要用到</Text>
          </View>
        )}

        {!loading && items.map((a) => (
          <View key={a.id} style={{ marginLeft: 12, marginRight: 12, marginTop: 12, backgroundColor: t.bgCard, borderRadius: 12, paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12 }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
              <Text numberOfLines={1} style={{ ...fs(15, true), color: t.textPrimary, flex: 1 }}>{a.receiverName}</Text>
              <Text style={{ ...fs(13), color: t.textSecondary, marginLeft: 8 }}>{a.phone}</Text>
              {a.isDefault && (
                <View style={{ marginLeft: 8, paddingLeft: 6, paddingRight: 6, paddingTop: 1, paddingBottom: 1, borderRadius: 6, backgroundColor: t.primaryLight }}>
                  <Text style={{ ...fs(10), color: t.primary }}>默认</Text>
                </View>
              )}
            </View>
            <Text style={{ ...fs(12), color: t.textSecondary, marginTop: 6 }}>{a.fullAddress}</Text>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 10, paddingTop: 8, borderStyle: 'solid', borderWidth: 0, borderTopWidth: 1, borderTopColor: t.borderLight }}>
              {!a.isDefault && (
                <View style={{ marginRight: 16 }} onClick={() => void doSetDefault(a)}>
                  <Text style={{ ...fs(12), color: t.primary }}>设为默认</Text>
                </View>
              )}
              <View style={{ marginRight: 16 }} onClick={() => goEdit(a.id)}>
                <Text style={{ ...fs(12), color: t.textSecondary }}>编辑</Text>
              </View>
              <View onClick={() => void doRemove(a)}>
                <Text style={{ ...fs(12), color: '#EF4444' }}>删除</Text>
              </View>
            </View>
          </View>
        ))}

        <View style={{ marginLeft: 12, marginRight: 12, marginTop: 16 }}>
          <View
            onClick={() => goEdit()}
            style={{ paddingTop: 13, paddingBottom: 13, borderRadius: 22, backgroundColor: t.primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ ...fs(15, true), color: '#FFFFFF' }}>新增收货地址</Text>
          </View>
        </View>

        <View style={{ height: 40 }} />
      </View>
    </PageLayout>
  )
}