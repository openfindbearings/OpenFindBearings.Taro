// 商家中心（v3.2.0 开源精简版）：自家管理员/员工的经营驾驶舱。
// 自上而下：店铺概况 → 数据概览(KPI) → 待办中心 → 功能宫格 → 勋章 → 实力提示。
// 商家中心只保留商品、成员、寻货与店铺资料等经营信息。
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import Icon from '../../components/Icon'
import MedalSummary from '../../components/MedalSummary'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import CustomTabBar from '../../components/CustomTabBar'
import MediaImage from '../../components/MediaImage'
import LoginGuide from '../../components/LoginGuide'
import ShareImageSheet from '../../components/ShareImageSheet'
import { getSharePosterUrl } from '../../utils/shareQr'
import { useAuthStore } from '../../stores/auth'
import { useMerchantStore } from '../../stores/merchant'
import { getMerchantAchievements, type AchievementWall } from '../../services/achievements'
import { getMyBearings, getMerchantStaff, getPendingStaffInvitations, getMerchantDetail } from '../../services/merchant'
import { getMerchantBuff, type MerchantBuff } from '../../services/points'
import { getMerchantGradeBand, MERCHANT_GRADE_LABELS } from '../../utils/level'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 内部统一提供
definePageConfig({ disableScroll: true })

/** 待办/概览统计：各计数优先级不高、失败即降级为 0，不影响页面主体 */
interface DashStats {
  /** 在售商品数（saleState=出售中/补货中） */
  onSale: number
  /** 待审商品数（reviewStatus=审核中） */
  pendingReview: number
  /** 在职成员数 */
  staff: number
  /** 待确认成员邀请数 */
  invites: number
  /** 粉丝数 */
  followers: number
}

/** 商家中心页 */
export default function MerchantHomePage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const current = useMerchantStore((s) => s.currentMerchant())
  const merchants = useMerchantStore((s) => s.merchants)
  const [ach, setAch] = useState<AchievementWall | null>(null)
  const [buff, setBuff] = useState<MerchantBuff | null>(null)
  const [stats, setStats] = useState<DashStats>({ onSale: 0, pendingReview: 0, staff: 0, invites: 0, followers: 0 })
  const [posterVisible, setPosterVisible] = useState(false)
  const [posterTs, setPosterTs] = useState(0)

  const isAdmin = current?.role === 'MerchantAdmin'

  useDidShow(() => {
    const mid = current?.merchantId
    if (!isLoggedIn || !mid) {
      setAch(null); setBuff(null)
      setStats({ onSale: 0, pendingReview: 0, staff: 0, invites: 0, followers: 0 })
      return
    }
    void getMerchantAchievements(mid).then((r) => setAch(r || null)).catch(() => setAch(null))
    void getMerchantBuff(mid).then(setBuff).catch(() => setBuff(null))

    // 概览/待办统计（各请求独立、失败降级 0，不阻塞主体）
    void getMyBearings({ onlyOnSale: true, page: 1, pageSize: 1 })
      .then((r) => setStats((s) => ({ ...s, onSale: r.totalCount ?? 0 })))
      .catch(() => {})
    void getMyBearings({ reviewStatus: 1, page: 1, pageSize: 1 })
      .then((r) => setStats((s) => ({ ...s, pendingReview: r.totalCount ?? 0 })))
      .catch(() => {})
    void getMerchantStaff()
      .then((r) => setStats((s) => ({ ...s, staff: (r.items ?? []).filter((m) => m.status === 'Active').length })))
      .catch(() => {})
    void getPendingStaffInvitations()
      .then((r) => setStats((s) => ({ ...s, invites: (r ?? []).length })))
      .catch(() => {})
    void getMerchantDetail(mid)
      .then((r) => setStats((s) => ({ ...s, followers: r?.followerCount ?? 0 })))
      .catch(() => {})
  })

  // 勋章展示序：最近点亮优先，最大 12 枚
  const medalItems = (ach?.items ?? [])
    .filter((i) => i.unlocked)
    .sort((a, b) => (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? ''))
    .slice(0, 12)

  // 功能宫格（全员：商品/成员/寻货；管理员+信息维护）
  const actions = [
    { url: '/pages/merchant/manage', icon: 'boxes', label: '商品管理' },
    { url: '/pages/merchant/members', icon: 'users', label: isAdmin ? '成员管理' : '员工列表' },
    { url: '/pages/merchant/demands', icon: 'clipboard-list', label: '寻货发布' },
    { url: '/pages/merchant/responses', icon: 'search', label: '寻货应答' },
        { url: '/pages/merchant/reviews?mine=1', icon: 'star', label: '我的评价' },
    { url: '/pages/merchant/profile', icon: 'file_text', label: '信息维护' },
  ]

  // 概览指标（KPI 宫格）：每项带详情页地址，点击直达对应页
  const kpis = [
    { label: '在售商品', value: `${stats.onSale}`, unit: '件', url: '/pages/merchant/manage' },
    { label: '粉丝', value: `${stats.followers}`, unit: '人', url: '' },
    { label: '在职成员', value: `${stats.staff}`, unit: '人', url: '/pages/merchant/members' },
    { label: '商家牌级', value: buff && buff.rank > 0 ? (MERCHANT_GRADE_LABELS[buff.rank] ?? `Lv${buff.rank}`) : '未定级', unit: '', url: '/pages/merchant/level' },
  ]

  // 待办事项（有则前置，点击直达处理入口）
  const todos = [
    { key: 'pendingReview', label: '待审商品', count: stats.pendingReview, hint: '提交上架待平台审核', url: '/pages/merchant/manage' },
    { key: 'invites', label: '待确认成员邀请', count: stats.invites, hint: '其他商家邀你加入', url: '/pages/merchant/members' },
  ].filter((x) => x.count > 0)

  if (!isLoggedIn) {
    return (
      <PageLayout nav={<NavBar title='商家中心' />} tabbar={<CustomTabBar />}>
        <LoginGuide icon='store' text='登录后查看商家中心' />
      </PageLayout>
    )
  }

  if (!current?.merchantId) {
    return (
      <PageLayout nav={<NavBar title='商家中心' />} tabbar={<CustomTabBar />}>
        <View style={{ display: 'flex', alignItems: 'center', marginTop: 60 }}>
          <Icon name='store' size={40} color={t.textTertiary} />
          <Text style={{ ...fs(14), color: t.textTertiary, marginTop: 12 }}>暂无生效中的商家，可在商家 tab 入驻或受聘</Text>
        </View>
      </PageLayout>
    )
  }

  return (
    <PageLayout nav={<NavBar title='商家中心' />} tabbar={<CustomTabBar />}>
      <View>
        {/* 头部：店铺概况——Logo + 名称 + 角色 + 等级彩牌 */}
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', margin: 16, marginBottom: 0, padding: 14, backgroundColor: t.bgCard, borderRadius: 12 }}>
          <MediaImage
            url={current.logoUrl}
            style={{ width: 44, height: 44, borderRadius: 10 }}
            fallback={
              <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: t.primaryLight, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <Icon name='store' size={22} color={t.primary} />
              </View>
            }
          />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={{ ...fs(17), color: t.textPrimary, fontWeight: '600', marginTop: 2 }} numberOfLines={1}>{current.merchantName}</Text>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
              <Text style={{ ...fs(12), color: t.textTertiary, marginRight: 8 }}>{isAdmin ? '管理员' : '员工'}</Text>
              {buff && buff.rank > 0 && (
                <View
                  style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', backgroundColor: getMerchantGradeBand(buff.rank).bg, borderRadius: 8, paddingLeft: 6, paddingRight: 4, paddingTop: 1, paddingBottom: 1 }}
                  onClick={() => Taro.navigateTo({ url: '/pages/merchant/level' })}
                >
                  <Text style={{ ...fs(10), color: '#FFFFFF', fontWeight: '600' }}>{MERCHANT_GRADE_LABELS[buff.rank] ?? ''}</Text>
                  <Icon name='chevron-right' size={11} color='#FFFFFF' />
                </View>
              )}
            </View>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
              {merchants.length > 0 && (
                <View
                  style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexShrink: 0, marginRight: 6, paddingLeft: 8, paddingRight: 8, paddingTop: 3, paddingBottom: 3, borderRadius: 10, borderStyle: 'solid', borderWidth: 1, borderColor: t.border }}
                  onClick={() => Taro.navigateTo({ url: '/pages/merchant/index' })}
                >
                  <Icon name='repeat' size={11} color={t.textSecondary} />
                  <Text style={{ ...fs(11), color: t.textSecondary, marginLeft: 3 }}>切换商户</Text>
                </View>
              )}
              <View
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexShrink: 0, marginRight: 6, paddingLeft: 8, paddingRight: 8, paddingTop: 3, paddingBottom: 3, borderRadius: 10, borderStyle: 'solid', borderWidth: 1, borderColor: t.border }}
                onClick={() => Taro.navigateTo({ url: `/pages/merchant/merchantDetail?id=${current.merchantId}` })}
              >
                <Icon name='eye' size={11} color={t.textSecondary} />
                <Text style={{ ...fs(11), color: t.textSecondary, marginLeft: 3 }}>店铺主页</Text>
              </View>
              <View
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexShrink: 0, marginRight: 6, paddingLeft: 8, paddingRight: 8, paddingTop: 3, paddingBottom: 3, borderRadius: 10, borderStyle: 'solid', borderWidth: 1, borderColor: t.border }}
                onClick={() => { setPosterTs(Date.now()); setPosterVisible(true) }}
              >
                <Icon name='image' size={11} color={t.textSecondary} />
                <Text style={{ ...fs(11), color: t.textSecondary, marginLeft: 3 }}>店铺海报</Text>
              </View>
            </View>
          </View>
        </View>

        {/* 1. 数据概览 */}
        <View style={{ margin: 16, marginTop: 12, padding: 14, backgroundColor: t.bgCard, borderRadius: 12 }}>
          <Text style={{ ...fs(15), color: t.textPrimary, fontWeight: '600' }}>数据概览</Text>
          <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 }}>
            {kpis.map((k) => (
              <View
                key={k.label}
                style={{ width: '50%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 6, paddingBottom: 6 }}
                onClick={k.url ? () => Taro.navigateTo({ url: k.url }) : undefined}
              >
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'baseline' }}>
                  <Text style={{ ...fs(18), color: t.primary, fontWeight: 'bold' }} numberOfLines={1}>{k.value}</Text>
                  {k.unit ? <Text style={{ ...fs(11), color: t.textTertiary, marginLeft: 2 }}>{k.unit}</Text> : null}
                </View>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 3 }}>
                  <Text style={{ ...fs(11), color: t.textSecondary }}>{k.label}</Text>
                  {k.url ? <Icon name='chevron-right' size={10} color={t.textTertiary} /> : null}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* 2. 待办中心 */}
        {todos.length > 0 && (
          <View style={{ margin: 16, marginTop: 12, padding: 14, backgroundColor: t.bgCard, borderRadius: 12 }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ ...fs(15), color: t.textPrimary, fontWeight: '600', flex: 1 }}>待办中心</Text>
              <Text style={{ ...fs(12), color: t.textTertiary }}>{todos.length} 项待处理</Text>
            </View>
            {todos.map((td, i) => (
              <View
                key={td.key}
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: i === 0 ? 10 : 0, paddingTop: i === 0 ? 0 : 12, borderStyle: 'solid', borderWidth: 0, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.borderLight }}
                onClick={() => Taro.navigateTo({ url: td.url })}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ ...fs(13), color: t.textPrimary }}>{td.label}</Text>
                  <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 2 }}>{td.hint}</Text>
                </View>
                <Text style={{ ...fs(16), color: t.primary, fontWeight: '600', marginRight: 4 }}>{td.count}</Text>
                <Icon name='chevron-right' size={14} color={t.textTertiary} />
              </View>
            ))}
          </View>
        )}

        {/* 3. 功能宫格 */}
        <View style={{ margin: 16, marginTop: 12, padding: 14, backgroundColor: t.bgCard, borderRadius: 12 }}>
          <Text style={{ ...fs(15), color: t.textPrimary, fontWeight: '600' }}>商家功能</Text>
          <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
            {actions.map((a) => (
              <View key={a.url} style={{ width: '33.33%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', padding: 10 }} onClick={() => Taro.navigateTo({ url: a.url })}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.primaryLight, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                  <Icon name={a.icon} size={22} color={t.primary} />
                </View>
                <Text style={{ ...fs(12), color: t.textSecondary, marginTop: 5 }}>{a.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 4. 勋章墙 */}
        {medalItems.length > 0 && (
          <View style={{ margin: 16, marginTop: 12 }}>
            <MedalSummary title='商家勋章' items={medalItems} total={ach?.unlockedCount ?? medalItems.length} onPress={() => Taro.navigateTo({ url: '/pages/merchant/medals' })} />
          </View>
        )}

        {/* 5. 商家福利提示（牌级权益） */}
        {buff && buff.labels.length > 0 && (
          <View style={{ margin: 16, marginTop: 12, padding: 14, backgroundColor: t.bgCard, borderRadius: 12 }}>
            <Text style={{ ...fs(15), color: t.textPrimary, fontWeight: '600' }}>商家福利</Text>
            <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
              {buff.labels.map((l) => (
                <View key={l} style={{ marginRight: 6, marginTop: 6, paddingLeft: 8, paddingRight: 8, paddingTop: 3, paddingBottom: 3, borderRadius: 10, backgroundColor: t.primaryLight }}>
                  <Text style={{ ...fs(11), color: t.primary }}>{l}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        <View style={{ height: 40 }} />
      </View>

      <ShareImageSheet
        visible={posterVisible}
        title={`${current.merchantName} · 店铺海报`}
        imageUrl={`${getSharePosterUrl('merchant', current.merchantId, 'poster')}&t=${posterTs}`}
        hint='保存图片后可印发名片、包装与展台物料，扫码进入店铺'
        imageSize={300}
        onClose={() => setPosterVisible(false)}
      />
    </PageLayout>
  )
}