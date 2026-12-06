// 权益详情页（v3.1.1 统一货架）：服务类权益（置顶卡等）单条详情。
// 入口：商城「权益」tab 卡片。开源版在详情页内直接「立即使用」——弹层选目标后兑换生效，不囤积。
// 置顶目标：寻货卡选我的进行中需求，商品卡选当前商户出售中的商品；商品卡走商家金支付。
// 闭源版预留「预先购买囤积」模式，届时在本页增加购买入口，本页兑换链路保持可用。
// RN 约束：仅 flex 布局、无 fixed/vh、Text 包裹、lineHeight/fontSize 数值。
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import BenefitCover from '../../components/BenefitCover'
import OverlaySheet from '../../components/OverlaySheet'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { useMerchantStore } from '../../stores/merchant'
import { getBenefit, redeemMallItem, redeemGift, type MallBenefitDetail } from '../../services/mall'
// v3.3.0 收货地址簿：兑换实物礼品选择地址
import { listAddresses, type UserAddress } from '../../services/address'
import { getMySourcingDemands } from '../../services/sourcing'
import { getMyBearings } from '../../services/merchant'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 统一提供
definePageConfig({ disableScroll: true })

/** 置顶目标（需求或商品，统一成名称 + 附加说明） */
interface PinTarget {
  id: string
  title: string
  note: string
  pinned: boolean
}


/** 权益详情页 */
export default function BenefitDetailPage() {
  const t = useTheme()
  const fs = useFs()
  const router = useRouter()
  const id = (router.params.id || '') as string
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [benefit, setBenefit] = useState<MallBenefitDetail | null>(null)
  const [loading, setLoading] = useState(true)
  // 直接使用：目标选择弹层
  const [sheetVisible, setSheetVisible] = useState(false)
  const [targets, setTargets] = useState<PinTarget[]>([])
  const [targetsLoading, setTargetsLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  // 实物礼品收货地址（服务权益不使用）：从地址簿选择，兑换传 addressId
  const [addresses, setAddresses] = useState<UserAddress[]>([])
  const [pickedAddress, setPickedAddress] = useState<UserAddress | null>(null)
  const [addrSheet, setAddrSheet] = useState(false)
  const [gBusy, setGBusy] = useState(false)

  // v3.2.1 实物礼品与置顶卡区分：kind=2 才是服务权益（置顶卡），kind=1 为实物礼品
  const isPin = (benefit?.kind ?? 2) === 2
  const isDemandPin = isPin && (benefit?.targetKind ?? 1) === 2

  // 进页加载：权益不存在或下架时展示空态
  useDidShow(() => {
    if (!id) { setLoading(false); return }
    setLoading(true)
    getBenefit(id)
      .then((r) => setBenefit(r || null))
      .catch(() => setBenefit(null))
      .finally(() => setLoading(false))
    // v3.3.0 地址簿：实物礼品兑换时选择收货地址（默认地址预选）
    if (isLoggedIn) {
      void listAddresses().then((list) => {
        const all = list || []
        setAddresses(all)
        setPickedAddress((prev) => prev ?? all.find((a) => a.isDefault) ?? all[0] ?? null)
      }).catch(() => { /* 静默，兑换时再提示 */ })
    }
  })

  /**
   * 打开目标选择：寻货卡加载进行中需求，商品卡加载当前商户出售中商品。
   * 开源版「立即使用」在此闭环；闭源囤积模式后续接入。
   */
  const openUse = async () => {
    if (!isLoggedIn) {
      Taro.showToast({ title: '请先登录', icon: 'none' })
      Taro.navigateTo({ url: '/pages/auth/login' })
      return
    }
    if (!benefit) return
    const isDemand = (benefit.targetKind ?? 1) === 2

    if (!isDemand) {
      const m = useMerchantStore.getState().currentMerchant()
      if (!m) {
        Taro.showToast({ title: '入驻商户后才能置顶商品', icon: 'none' })
        return
      }
    }

    setSheetVisible(true)
    setTargetsLoading(true)
    setTargets([])
    try {
      if (isDemand) {
        const list = await getMySourcingDemands()
        setTargets((list || [])
          .filter((d) => d.status === 1)
          .map((d) => ({
            id: d.id,
            title: d.partNumber || '未命名需求',
            note: d.isPinned ? '置顶中' : '进行中',
            pinned: !!d.isPinned
          })))
      } else {
        const r = await getMyBearings({ onlyOnSale: true, pageSize: 50 })
        setTargets(((r?.items || []) as any[]).map((b) => ({
          id: b.id,
          title: b.bearingPartNumber || '未命名商品',
          note: b.priceDescription || '出售中',
          pinned: false
        })))
      }
    } catch {
      setTargets([])
    }
    setTargetsLoading(false)
  }

  /** 实物礼品兑换：收货三件套必填，成功后跳订单页查看物流 */
  const doGiftRedeem = async () => {
    if (!benefit || gBusy) return
    if (!pickedAddress) {
      Taro.showToast({ title: '请先选择收货地址', icon: 'none' })
      setAddrSheet(true)
      return
    }
    setGBusy(true)
    try {
      const r = await redeemGift(benefit.id, pickedAddress.receiverName, pickedAddress.phone,
        pickedAddress.fullAddress, `gift-${benefit.id}-${Date.now()}`, pickedAddress.id)
      Taro.showToast({ title: `兑换成功 -${r.pointsSpent}`, icon: 'success' })
      setTimeout(() => Taro.navigateTo({ url: '/pages/my/orders' }), 600)
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '兑换失败', icon: 'none' })
    } finally {
      setGBusy(false)
    }
  }

  /** 选定目标后直接兑换（商品卡走商家金，寻货卡走个人积分） */
  const doRedeem = async (target: PinTarget) => {
    if (!benefit || busy) return
    setBusy(true)
    try {
      const useTreasury = (benefit.targetKind ?? 1) !== 2
      const r = await redeemMallItem(benefit.id, target.id, `benefit-${benefit.id}-${Date.now()}`, useTreasury)
      setSheetVisible(false)
      Taro.showToast({ title: `已生效 -${r.pointsSpent}`, icon: 'success' })
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '兑换失败', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageLayout nav={<NavBar title='权益详情' showBack />}>
      <View>
        {loading && (
          <View style={{ padding: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...fs(14), color: t.textSecondary }}>加载中…</Text>
          </View>
        )}

        {!loading && !benefit && (
          <View style={{ paddingTop: 80, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Icon name='alert-circle' size={48} color={t.border} />
            <Text style={{ ...fs(15), color: t.textSecondary, marginTop: 12 }}>权益不存在或已下架</Text>
          </View>
        )}

        {!loading && benefit && (
          <View style={{ marginLeft: 12, marginRight: 12, marginTop: 12 }}>
            {/* 卡面：底图 + 时长叠字（与商城列表同款组件） */}
            <View style={{ borderRadius: 16, overflow: 'hidden', backgroundColor: t.bgCard }}>
              <BenefitCover
                variant={isDemandPin ? 'demand' : 'product'}
                badge={isPin ? String(benefit.durationHours ?? 0) : ''}
                unit={isPin ? '小时' : ''}
                label={isPin ? (isDemandPin ? '寻货置顶' : '商品置顶') : '实物礼品'}
                height={170}
              />
              <View style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 14, paddingBottom: 2 }}>
                <Text style={{ ...fs(17, true), color: t.textPrimary }}>{benefit.name}</Text>
                <Text style={{ ...fs(12), color: t.textSecondary, marginTop: 4 }}>
                  {isPin ? (isDemandPin ? '寻货需求置顶 · 公开大厅优先展示' : '商品置顶 · 商家列表优先展示') : '积分兑换 · 商家发货'}
                </Text>
              </View>

              {/* 说明 */}
              <View style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 14, paddingBottom: 14 }}>
                <Text style={{ ...fs(13), color: t.textTertiary }}>权益说明</Text>
                <Text style={{ ...fs(14), color: t.textPrimary, marginTop: 6 }}>{benefit.description || '暂无说明'}</Text>
              </View>

              {/* 参数行 */}
              <View style={{ paddingLeft: 16, paddingRight: 16, paddingBottom: 14 }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingTop: 8 }}>
                  <Text style={{ ...fs(13), color: t.textTertiary, width: 72 }}>{isPin ? '适用对象' : '发货方式'}</Text>
                  <Text style={{ ...fs(14), color: t.textPrimary }}>{isPin ? (isDemandPin ? '我的寻货需求' : '我的在售商品') : '商家发货'}</Text>
                </View>
                {isPin && (
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingTop: 8 }}>
                    <Text style={{ ...fs(13), color: t.textTertiary, width: 72 }}>有效期</Text>
                    <Text style={{ ...fs(14), color: t.textPrimary }}>{benefit.durationHours ?? 0} 小时</Text>
                  </View>
                )}
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingTop: 8 }}>
                  <Text style={{ ...fs(13), color: t.textTertiary, width: 72 }}>库存</Text>
                  <Text style={{ ...fs(14), color: t.textPrimary }}>{benefit.stock < 0 ? '不限量' : `${Math.max(benefit.stock - benefit.soldCount, 0)} 件`}</Text>
                </View>
              </View>
            </View>

            {/* 价格与操作：服务权益选目标生效，实物礼品填收货信息后兑换 */}
            <View style={{ marginTop: 14, backgroundColor: t.bgCard, borderRadius: 14, paddingLeft: 16, paddingRight: 16, paddingTop: 14, paddingBottom: 14 }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ ...fs(13), color: t.textTertiary }}>所需积分</Text>
                <View style={{ flex: 1 }} />
                <Text style={{ ...fs(20, true), color: t.primary }}>{benefit.pointsPrice} 积分</Text>
              </View>

              {benefit.kind === 1 ? (
                <>
                  {/* 实物礼品：从地址簿选择收货地址（v3.3.0） */}
                  <Text style={{ ...fs(13), color: t.textTertiary, marginTop: 12 }}>收货地址</Text>
                  <View
                    onClick={() => setAddrSheet(true)}
                    style={{ marginTop: 8, backgroundColor: t.bgInput, borderRadius: 10, paddingLeft: 12, paddingRight: 12, paddingTop: 10, paddingBottom: 10, display: 'flex', flexDirection: 'row', alignItems: 'center' }}
                  >
                    <View style={{ flex: 1 }}>
                      {pickedAddress ? (
                        <>
                          <Text style={{ ...fs(14), color: t.textPrimary }}>{pickedAddress.receiverName}  {pickedAddress.phone}</Text>
                          <Text numberOfLines={2} style={{ ...fs(12), color: t.textSecondary, marginTop: 3 }}>{pickedAddress.fullAddress}</Text>
                        </>
                      ) : (
                        <Text style={{ ...fs(14), color: t.textTertiary }}>请选择收货地址</Text>
                      )}
                    </View>
                    <Icon name='chevron_right' size={16} color={t.textTertiary} />
                  </View>
                  <View
                    onClick={() => void doGiftRedeem()}
                    style={{ marginTop: 14, paddingTop: 12, paddingBottom: 12, borderRadius: 22, backgroundColor: t.primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Text style={{ ...fs(15, true), color: '#FFFFFF' }}>{gBusy ? '处理中…' : '立即兑换'}</Text>
                  </View>
                </>
              ) : (
                <View
                  onClick={() => void openUse()}
                  style={{ marginTop: 14, paddingTop: 12, paddingBottom: 12, borderRadius: 22, backgroundColor: t.primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ ...fs(15, true), color: '#FFFFFF' }}>{busy ? '处理中…' : '立即使用'}</Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* 目标选择弹层：选定即兑换生效（开源直接使用） */}
        <OverlaySheet visible={sheetVisible} onClose={() => { if (!busy) setSheetVisible(false) }}>
          <View style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 16, paddingBottom: 24 }}>
            <Text style={{ ...fs(16, true), color: t.textPrimary }}>
              {(benefit?.targetKind ?? 1) === 2 ? '选择要置顶的寻货' : '选择要置顶的商品'}
            </Text>
            {targetsLoading && (
              <View style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ ...fs(14), color: t.textSecondary }}>加载中…</Text>
              </View>
            )}
            {!targetsLoading && targets.length === 0 && (
              <View style={{ paddingTop: 28, paddingBottom: 28, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <Icon name='inbox' size={40} color={t.border} />
                <Text style={{ ...fs(14), color: t.textSecondary, marginTop: 10 }}>
                  {(benefit?.targetKind ?? 1) === 2 ? '暂无进行中的寻货需求' : '暂无出售中的商品'}
                </Text>
              </View>
            )}
            {!targetsLoading && targets.map((x) => (
              <View
                key={x.id}
                onClick={() => void doRedeem(x)}
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingTop: 12, paddingBottom: 12, borderStyle: 'solid', borderWidth: 0, borderBottomWidth: 1, borderBottomColor: t.border }}
              >
                <Icon name='package' size={18} color={t.textTertiary} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={{ ...fs(15), color: t.textPrimary }}>{x.title}</Text>
                  <Text style={{ ...fs(12), color: x.pinned ? t.primary : t.textTertiary, marginTop: 2 }}>{x.note}</Text>
                </View>
                <Icon name='chevron-right' size={16} color={t.textTertiary} />
              </View>
            ))}
          </View>
        </OverlaySheet>

        {/* 收货地址选择弹层（v3.3.0）：默认地址预选，底部管理入口 */}
        <OverlaySheet visible={addrSheet} onClose={() => setAddrSheet(false)}>
          <View style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 16, paddingBottom: 24 }}>
            <Text style={{ ...fs(16, true), color: t.textPrimary }}>选择收货地址</Text>
            {addresses.length === 0 && (
              <View style={{ paddingTop: 24, paddingBottom: 24, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <Icon name='map-pin' size={40} color={t.border} />
                <Text style={{ ...fs(14), color: t.textSecondary, marginTop: 10 }}>还没有收货地址</Text>
              </View>
            )}
            {addresses.map((a) => (
              <View
                key={a.id}
                onClick={() => { setPickedAddress(a); setAddrSheet(false) }}
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingTop: 12, paddingBottom: 12, borderStyle: 'solid', borderWidth: 0, borderBottomWidth: 1, borderBottomColor: t.borderLight }}
              >
                <View style={{ flex: 1 }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ ...fs(15), color: t.textPrimary }}>{a.receiverName}</Text>
                    <Text style={{ ...fs(12), color: t.textSecondary, marginLeft: 8 }}>{a.phone}</Text>
                    {a.isDefault && (
                      <Text style={{ ...fs(10), color: t.primary, marginLeft: 6 }}>默认</Text>
                    )}
                  </View>
                  <Text numberOfLines={2} style={{ ...fs(12), color: t.textSecondary, marginTop: 3 }}>{a.fullAddress}</Text>
                </View>
                {pickedAddress?.id === a.id && <Icon name='check' size={18} color={t.primary} />}
              </View>
            ))}
            <View
              onClick={() => { setAddrSheet(false); Taro.navigateTo({ url: '/pages/my/addresses' }) }}
              style={{ marginTop: 14, paddingTop: 11, paddingBottom: 11, borderRadius: 20, backgroundColor: t.bgInput, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ ...fs(14), color: t.textPrimary }}>管理收货地址</Text>
            </View>
          </View>
        </OverlaySheet>

        <View style={{ height: 40 }} />
      </View>
    </PageLayout>
  )
}