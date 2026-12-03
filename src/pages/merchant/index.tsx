// 入驻/商家页（Tab 根页）——v1.8.0 现代化改版：顶部对齐的"商户卡片列表"
// 改动说明：
//   1. 原占位居中式布局对"一人多商户 + 申请状态可见"承载不足且视觉过时，改为商户卡片流；
//   2. 每商户一行带状态徽标（已生效/审核中/未通过），审核中不再露出"申请入驻"大按钮（防重复提交），
//      但仍保留"＋ 申请入驻其他商户"入口（一人多商户天然成立）；
//   3. 当前生效商户内联展示"商品/成员/信息维护"操作与认证/执照入口；点击其它生效商户卡即切换为当前；
//   4. 数据来源 stores/merchant 的 applications（全量非 Draft），后端零改动；
//   5. 撤回申请改为京东购物车式左滑操作条（SwipeCell），移除卡底独立"撤回申请"按钮，卡面更精简；
//   6. Badge/MerchantCard 由"页面函数内定义"提升为模块级组件——函数内定义使每次父级重渲染都生成
//      新组件类型，React 按类型变化整棵子树 remount，SwipeCell 内部拖拽态被清零，正是"滑出后缩回
//      定不住"的根因（松手 onOpenChange 触发页面 setState 即重渲染）；提升后组件实例稳定。
import Icon from '../../components/Icon'
import { View, Text, Image } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { useState } from 'react'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { useMerchantStore } from '../../stores/merchant'
import { useNotificationStore } from '../../stores/notification'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import CustomTabBar from '../../components/CustomTabBar'
import { currentStackDepth } from '../../utils/navBack'
import SwipeCell, { type SwipeCellAction } from '../../components/SwipeCell'
import { withdrawApplication, deleteApplication, requestVerifyMerchant, getPendingStaffInvitations, acceptStaffInvitation, declineStaffInvitation, merchantRoleLabel, type MerchantApplication, type PendingStaffInvitation } from '../../services/merchant'
import { showConfirmDialog } from '../../components/ConfirmDialog'
import { usableImage } from '../../services/config'
import './index.scss'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 内部统一提供
definePageConfig({ disableScroll: true })

/** 角色码转中文：改动说明（v2.13.2 收敛）委托 merchantRoleLabel 唯一来源 */
const roleLabel = merchantRoleLabel

/** 状态徽标元数据（文案 + 语义色），主题 token 由调用方传入 */
function statusMeta(t: ReturnType<typeof useTheme>, s: string): { label: string; color: string } {
  if (s === 'Active') return { label: '已生效', color: t.success }
  if (s === 'Pending') return { label: '审核中', color: t.warning }
  if (s === 'Suspended') return { label: '未通过', color: t.danger }
  return { label: s, color: t.textTertiary }
}

/** 状态徽标（圆点 + 文字，胶囊底）。模块级组件：见文件头改动说明 6 */
function Badge({ status }: { status: string }) {
  const t = useTheme()
  const fs = useFs()
  const meta = statusMeta(t, status)
  return (
    // 改动说明（v1.4.11）：状态徽标固定宽度，避免被同行长名称挤压变形
    <View className='mch-badge' style={{ backgroundColor: t.bgBadge, flexShrink: 0 }}>
      <View className='mch-badge-dot' style={{ backgroundColor: meta.color }} />
      <Text className='mch-badge-text' style={{ ...fs(12), color: meta.color }}>{meta.label}</Text>
    </View>
  )
}

interface MerchantCardProps {
  m: MerchantApplication
  /** 当前处于左滑展开态的商户 id（页面级互斥） */
  swipeOpenId: string | null
  /** 展开态变化：open 传该卡 id，close 传 null */
  onSwipeOpenChange: (id: string | null) => void
}

/**
 * 单个商户卡：Pending 卡外包 SwipeCell（左滑露出撤回），Suspended 卡外包 SwipeCell（左滑露出删除、
 * 点击进修改重提编辑页），其余状态直接渲染。
 * 模块级组件：见文件头改动说明 6（防 remount 丢 SwipeCell 状态）。
 */
function MerchantCard({ m, swipeOpenId, onSwipeOpenChange }: MerchantCardProps) {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const currentMerchantId = useMerchantStore((s) => s.currentMerchantId)
  const fetchApplications = useMerchantStore((s) => s.fetchApplications)
  // 改动说明（v1.4.28 批次二）：列表页是唯一切换入口——「切换」立即进该商户工作台，
  //   「设为默认」只改后端偏好，下次冷启动/TabBar 用它
  const defaultMerchantId = useMerchantStore((s) => s.defaultMerchantId)
  const setDefaultMerchant = useMerchantStore((s) => s.setDefaultMerchant)
  // 改动说明（2026-11-29 修复）：卡片内直接调用 switchMerchant，但此前只在页面组件取过，
  // 卡片里是未定义标识符，点「切换」或点非当前商户卡会抛 ReferenceError（构建期不报，运行期崩）
  const switchMerchant = useMerchantStore((s) => s.switchMerchant)

  const isCurrent = m.merchantId === currentMerchantId
  const isActive = m.status === 'Active'
  // 改动说明（v2.6.0）：Pending 左滑=撤回、Suspended 左滑=删除，两态都外包 SwipeCell
  const swipeable = m.status === 'Pending' || m.status === 'Suspended'
  const src = m.logoUrl ? usableImage(m.logoUrl) : ''

  // 卡片通用阴影（RN：iOS shadow 四件套 + Android elevation）
  const cardShadow = {
    shadowColor: t.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
    shadowOpacity: 1,
    elevation: 2
  } as const

  // 改动说明（v2.6.0）：Suspended 卡点击已改为带 merchantId 进编辑页，原卡内 goApply（跳空白向导）移除

  /** 切换商户（v1.4.28）：更新当前上下文并进入该商户工作台 */
  const handleSwitch = async (item: MerchantApplication) => {
    await switchMerchant(item.merchantId)
    // 改动说明（v1.4.51）：商家中心是 tab 主页，切换后用 redirectTo 顶掉列表页，
    //   使其重新成为栈根（返回->首页、无转场动画），而不是叠在列表之上
    Taro.redirectTo({ url: '/pages/merchant/home' })

  }
  /** 设为默认商户（v1.4.28）：调后端更新账号偏好，成功后给轻提示 */
  const handleSetDefault = async (item: MerchantApplication) => {
    const res = await setDefaultMerchant(item.merchantId)
    // 改动说明（v1.4.50）：成功/已是默认都按成功提示；失败时透出后端原因，便于定位
    Taro.showToast({ title: res.ok ? (res.message || '已设为默认商户') : (res.message || '设置失败，请重试'), icon: 'none' })
  }

  /** 删除被驳回申请：二次确认后调 BFF，成功后刷新列表（self 卡消失 / claim 退回公共池） */
  const onDelete = () => {
    showConfirmDialog({
      title: '删除被驳回申请',
      content: '删除后该驳回记录将被清除，之后可重新申请入驻。确定删除？',
      confirmColor: '#EF4444'
    })
      .then(async (ok) => {
        if (!ok) return
        try {
          const r = await deleteApplication(m.merchantId)
          Taro.showToast({ title: r?.message || '已删除', icon: 'none' })
  void fetchApplications()
        } catch (e) {
          Taro.showToast({ title: (e as { message?: string })?.message || '删除失败', icon: 'none' })
        }
      })
  }

  /** 点击商户卡：生效商户切换为当前；未通过则带商户 id 进"修改并重新提交"编辑页（v2.6.0，原为跳空白向导） */
  const onCardTap = () => {
    if (m.status === 'Active') {
      // 改动说明（v2.6.0 用户定案）：当前商家整卡点击直进商家管理页（与勋章卡交互一致），
      //   非当前商家点击=切换当前（原"商家管理"按钮删除）
      if (m.merchantId === currentMerchantId) void Taro.navigateTo({ url: '/pages/merchant/home' })
      else void switchMerchant(m.merchantId)
    } else if (m.status === 'Suspended') {
      if (!isLoggedIn) { Taro.showToast({ title: '先登录', icon: 'none' }); return }
      Taro.navigateTo({ url: `/pages/merchant/apply?merchantId=${m.merchantId}` })
    }
  }

  /** 撤回待审核申请：二次确认后调 BFF，成功后刷新列表（self 卡消失回申请态 / claim 退回公共池） */
  const onWithdraw = () => {
    showConfirmDialog({
      title: '撤回入驻申请',
      content: '撤回后该待审核申请将被取消，可稍后重新申请。确定撤回？',
      confirmColor: '#EF4444'
    })
      .then(async (ok) => {
        if (!ok) return
        try {
          const r = await withdrawApplication(m.merchantId)
          Taro.showToast({ title: r?.message || '已撤回', icon: 'none' })
          void fetchApplications()
        } catch (e) {
          Taro.showToast({ title: (e as { message?: string })?.message || '撤回失败', icon: 'none' })
        }
      })
  }

  /** 申请认证（v1.7.3）：后端按材料矩阵校验，缺项 400 文案透传引导去信息维护补件 */
  const onRequestVerify = () => {
    requestVerifyMerchant(m.merchantId)
      .then((r) => {
        Taro.showToast({ title: r?.message || '认证申请已提交，平台将优先审核', icon: 'none' })
        void fetchApplications()
      })
      .catch((e: any) => Taro.showToast({ title: e?.message || '申请失败', icon: 'none' }))
  }

  const card = (
    <View className='mch-card'
      // 改动说明：swipeable 时阴影/下边距上移到 SwipeCell 容器（容器 overflow:hidden 会裁掉卡片自身阴影），
      //   卡片自身置 marginBottom:0 防撑高容器导致操作条底部漏出
      style={{ backgroundColor: t.bgCard, ...(swipeable ? { marginBottom: 0 } : cardShadow) }}
      onClick={onCardTap}
    >
      {/* 顶部色带（v1.4.38）：头像 + 名称 + 认证，右下角当前/默认胶囊；信息区与操作区分层，避免全部挤在色带里 */}
      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 14, paddingTop: 12, paddingBottom: 12, borderTopLeftRadius: 12, borderTopRightRadius: 12, backgroundColor: isActive ? t.primary : t.bgInput }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center', backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : t.bgCard, overflow: 'hidden' }}>
          {src
            ? <Image className='mch-avatar-img' src={src} mode='aspectFit' style={{ width: 40, height: 40 }} />
            : <Text style={{ ...fs(17), color: isActive ? t.textOnPrimary : t.primary, fontWeight: '600' }}>{(m.merchantName || '商').slice(0, 1)}</Text>}
        </View>
        <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', minWidth: 0 }}>
            <Text style={{ ...fs(15), color: isActive ? t.textOnPrimary : t.textPrimary, fontWeight: '600', flexShrink: 1, minWidth: 0 }} numberOfLines={1}>{m.merchantName}</Text>
            {isActive && m.isVerified && (
              <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginLeft: 6, paddingLeft: 6, paddingRight: 6, paddingTop: 1, paddingBottom: 1, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.22)', flexShrink: 0 }}>
                <Text style={{ ...fs(10), color: t.textOnPrimary, fontWeight: '600' }}>已认证</Text>
              </View>
            )}
          </View>
          <Text style={{ ...fs(12), color: isActive ? 'rgba(255,255,255,0.85)' : t.textTertiary, marginTop: 2 }} numberOfLines={1}>
            {isActive ? (roleLabel(m.role) || '商户成员') : '审核未通过，点击修改重新提交'}
          </Text>
        </View>
        {isActive && isCurrent && (
          <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginLeft: 6, paddingLeft: 8, paddingRight: 8, paddingTop: 2, paddingBottom: 2, borderRadius: 10, backgroundColor: '#FFFFFF', flexShrink: 0 }}>
            <Text style={{ ...fs(10), color: t.primary, fontWeight: '600' }}>当前</Text>
          </View>
        )}
        {isActive && !isCurrent && m.merchantId === defaultMerchantId && (
          <View style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginLeft: 6, paddingLeft: 8, paddingRight: 8, paddingTop: 2, paddingBottom: 2, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.9)', flexShrink: 0 }}>
            <Text style={{ ...fs(10), color: t.primary, fontWeight: '600' }}>默认</Text>
          </View>
        )}
      </View>

      {/* 信息区：状态徽标 + 审核提示 / 驳回原因（白底，与色带分离） */}
      <View style={{ paddingLeft: 14, paddingRight: 14, paddingTop: 10, paddingBottom: 10 }}>
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ ...fs(12), color: t.textTertiary, flex: 1 }}>状态</Text>
          <Badge status={m.status} />
        </View>
        {m.status === 'Pending' && (
          <View style={{ marginTop: 6 }}>
            <Text style={{ ...fs(12), color: t.textTertiary }}>已提交，左滑可撤回</Text>
            <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 2 }}>预计 1–3 个工作日完成审核</Text>
          </View>
        )}
        {m.status === 'Suspended' && m.rejectReason && (
          <Text style={{ ...fs(12), color: t.danger, marginTop: 6 }} numberOfLines={2}>驳回原因：{m.rejectReason}</Text>
        )}
      </View>

      {/* 操作区：切换 / 设为默认 / 申请认证，等分文字按钮 */}
      {isActive && ((!isCurrent) || m.merchantId !== defaultMerchantId || (isCurrent && m.role === 'MerchantAdmin' && !m.isVerified)) && (
        <View className='mch-actions' style={{ borderStyle: 'solid', borderWidth: 0, borderTopWidth: 1, borderTopColor: t.borderLight }}>
          {!isCurrent && (
            <View
              className='mch-action'
              style={{ backgroundColor: t.primaryLight }}
              onClick={(e: any) => { e?.stopPropagation?.(); void handleSwitch(m) }}
            >
              <Text style={{ ...fs(13), color: t.primary }}>切换</Text>
            </View>
          )}
          {m.merchantId !== defaultMerchantId && (
            <View
              className='mch-action'
              style={{ backgroundColor: t.bgInput }}
              onClick={(e: any) => { e?.stopPropagation?.(); void handleSetDefault(m) }}
            >
              <Text style={{ ...fs(13), color: t.textSecondary }}>设为默认</Text>
            </View>
          )}
          {isCurrent && m.role === 'MerchantAdmin' && !m.isVerified && (
            <View
              className='mch-action'
              style={{ backgroundColor: t.bgInput }}
              onClick={(e: any) => {
                e?.stopPropagation?.()
                if (m.verifyRequested) Taro.showToast({ title: '认证申请已提交，平台将优先审核', icon: 'none' })
                else onRequestVerify()
              }}
            >
              <Text style={{ ...fs(13), color: m.verifyRequested ? t.textTertiary : t.primary }}>
                {m.verifyRequested ? '已申请认证' : '申请认证'}
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  )

  if (!swipeable) return card

  // 审核中卡：左滑露出撤回操作条；被拒卡：左滑露出删除操作条（京东购物车式，替代独立按钮）
  const actions: SwipeCellAction[] = [{
    key: m.status === 'Pending' ? 'withdraw' : 'delete',
    label: m.status === 'Pending' ? '撤回' : '删除',
    color: t.textOnPrimary,
    bg: t.danger,
    onPress: () => { onSwipeOpenChange(null); if (m.status === 'Pending') onWithdraw(); else onDelete() }
  }]
  return (
    <SwipeCell
      actions={actions}
      opened={swipeOpenId === m.merchantId}
      onOpenChange={(o) => onSwipeOpenChange(o ? m.merchantId : null)}
      containerStyle={{ ...cardShadow, marginBottom: 12 }}
    >
      {card}
    </SwipeCell>
  )
}

export default function MerchantPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const merchants = useMerchantStore((s) => s.merchants)
  const applications = useMerchantStore((s) => s.applications)
  const pendingCount = useMerchantStore((s) => s.pendingCount)
  const fetchApplications = useMerchantStore((s) => s.fetchApplications)

  // 左滑互斥：全页同时只允许一张卡处于展开态，记录展开卡的 merchantId
  const [swipeOpenId, setSwipeOpenId] = useState<string | null>(null)

  // 改动说明（v1.7.4 邀请确认制）：发给我的待确认商户邀请，横幅展示、同意/拒绝后就地移除
  const [invitations, setInvitations] = useState<PendingStaffInvitation[]>([])
  const [inviteBusy, setInviteBusy] = useState(false)

  // 改动说明（入驻页 tab 化）：栈深决定底部 TabBar 与返回箭头——栈底是 tab 根页（挂底栏、无箭头），
  // 栈内是从商家中心/通知进入的二级页（显示返回箭头、不挂底栏）
  const [stackDepth, setStackDepth] = useState(() => currentStackDepth())

  useDidShow(() => {
    // 改动说明：从二级页返回或重新切到本 tab 时重算栈深，切换底部栏与返回箭头
    setStackDepth(currentStackDepth())
    if (isLoggedIn) {
      fetchApplications().catch(() => { /* 拉取失败保持当前状态 */ })
      // 改动说明（v1.4.50）：同步刷新 profile，用服务端 defaultMerchantId 校正「默认」标记与按钮；
      //   否则换机/他端改过默认后本机仍按旧值渲染，出现「已是默认却还能点设为默认」
      useAuthStore.getState().fetchProfile().catch(() => { /* 忽略 */ })
      // 邀请列表拉取失败静默（横幅属增强信息，不打扰主流程）
      getPendingStaffInvitations().then(setInvitations).catch(() => { /* 忽略 */ })
    }
  })

  /** 接受/拒绝邀请：成功后刷新邀请列表与商户列表（入伙后"我的商户"会多一家） */
  const onInviteDecision = (inv: PendingStaffInvitation, accept: boolean) => {
    if (inviteBusy) return
    const action = accept ? acceptStaffInvitation : declineStaffInvitation
    showConfirmDialog({
      title: accept ? '接受邀请' : '拒绝邀请',
      content: accept ? `接受后你将以${inv.role === 'MerchantAdmin' ? '管理员' : '员工'}身份加入「${inv.merchantName}」。` : `确定拒绝「${inv.merchantName}」的邀请？`
    }).then(async (ok) => {
      if (!ok) return
      setInviteBusy(true)
      try {
        const r = await action(inv.invitationId)
        Taro.showToast({ title: r?.message || (accept ? '已接受邀请' : '已拒绝邀请'), icon: accept ? 'success' : 'none' })
        setInvitations((list) => list.filter((x) => x.invitationId !== inv.invitationId))
        fetchApplications().catch(() => { /* 忽略 */ })
        // 改动说明（v1.7.8）：服务端处理邀请时已核销对应站内信（标已读），
        //   此处立即刷新未读计数，"我的"角标同步消减不残留
        void useNotificationStore.getState().fetchUnread()
      } catch (e: any) {
        Taro.showToast({ title: e?.message || '操作失败', icon: 'none' })
      } finally {
        setInviteBusy(false)
      }
    })
  }

  const goApply = () => {
    if (!isLoggedIn) { Taro.showToast({ title: '请先登录', icon: 'none' }); return }
    Taro.navigateTo({ url: '/pages/merchant/apply' })
  }

  // 卡片通用阴影（RN：iOS shadow 四件套 + Android elevation），页面级空态/引导卡使用
  const cardShadow = {
    shadowColor: t.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
    shadowOpacity: 1,
    elevation: 2
  } as const

  // 改动说明（v1.4.35）：页面标题固定为「商家列表」，不再随入驻状态变化（动态标题与 TabBar 文案混淆，且返回后标题跳变）
  // 改动说明（2026-12-03）：改为按栈深分流标题——tab 根页用「入驻」与底栏文案一致；
  //   二级页（商家中心「切换商户」/通知进入）仍用「商家列表」。标题只随栈深变化、不随登录/入驻状态变化，不会出现跳变
  const merchantTitle = stackDepth <= 1 ? '入驻' : '商家列表'


  return (
    <PageLayout
      nav={<NavBar title={merchantTitle} showBack={stackDepth > 1} />}
      tabbar={stackDepth <= 1 ? <CustomTabBar /> : undefined}
    >
      <View className='mch-body'>

        {/* 待确认商户邀请横幅（v1.7.4 邀请确认制） */}
        {invitations.length > 0 && (
          <View style={{ marginTop: 12 }}>
            {invitations.map((inv) => (
              <View key={inv.invitationId} style={{ backgroundColor: t.bgCard, borderRadius: 12, padding: 14, marginBottom: 10, ...cardShadow }}>
                <Text style={{ ...fs(14), color: t.textPrimary }}>
                  {inv.invitedByName ? `${inv.invitedByName} 邀请你` : '你收到一条邀请'}加入「{inv.merchantName}」
                </Text>
                <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 4 }}>
                  身份：{inv.role === 'MerchantAdmin' ? '管理员' : '员工'}
                </Text>
                <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10 }}>
                  <View
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingLeft: 16, paddingRight: 16, paddingTop: 6, paddingBottom: 6, marginRight: 10, backgroundColor: t.bgInput }}
                    onClick={() => onInviteDecision(inv, false)}
                  >
                    <Text style={{ ...fs(13), color: t.textSecondary }}>拒绝</Text>
                  </View>
                  <View
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingLeft: 16, paddingRight: 16, paddingTop: 6, paddingBottom: 6, backgroundColor: inviteBusy ? t.textTertiary : t.primary }}
                    onClick={() => onInviteDecision(inv, true)}
                  >
                    <Text style={{ ...fs(13), color: t.textOnPrimary }}>接受</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* 未登录引导 */}
        {!isLoggedIn ? (
          <View className='mch-card' style={{ backgroundColor: t.bgCard, ...cardShadow, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 24 }}>
            <Text style={{ ...fs(14), color: t.textSecondary, textAlign: 'center' }}>登录后可申请入驻与管理店铺</Text>
            <View className='mch-primary' style={{ backgroundColor: t.primary, alignSelf: 'stretch' }}
              onClick={() => Taro.navigateTo({ url: '/pages/auth/login' })}>
              <Text style={{ ...fs(15), color: t.textOnPrimary }}>去登录</Text>
            </View>
          </View>
        ) : applications.length > 0 ? (
          <>
            <View className='mch-section'>
              <Text className='mch-section-title' style={{ ...fs(14), color: t.textPrimary }}>所有商户</Text>
              <Text className='mch-section-count' style={{ ...fs(12), color: t.textTertiary }}>
                {merchants.length} 家已生效{pendingCount > 0 ? ` · ${pendingCount} 家审核中` : ''}
              </Text>
            </View>

            {applications.map((m) => (
              <MerchantCard key={m.merchantId} m={m} swipeOpenId={swipeOpenId} onSwipeOpenChange={setSwipeOpenId} />
            ))}

            {/* 虚线新增卡：一人多商户，始终可再申请一家 */}
            <View className='mch-add' style={{ borderColor: t.border }} onClick={goApply}>
              <Icon name='plus' size={16} color={t.primary} />
              <Text style={{ ...fs(14), color: t.primaryText, marginLeft: 6 }}>申请入驻其他商户</Text>
            </View>
          </>
        ) : (
          /* 空状态：无任何申请 */
          <View className='mch-card' style={{ backgroundColor: t.bgCard, ...cardShadow, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 24 }}>
            <Text style={{ ...fs(14), color: t.textSecondary, textAlign: 'center' }}>你还没有入驻任何商户</Text>
            <View className='mch-primary' style={{ backgroundColor: t.primary, alignSelf: 'stretch' }} onClick={goApply}>
              <Text style={{ ...fs(15), color: t.textOnPrimary }}>申请入驻</Text>
            </View>
          </View>
        )}
      </View>
    </PageLayout>
  )
}