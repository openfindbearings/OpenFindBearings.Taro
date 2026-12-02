// 消息中心页：站内信收件箱（v1.7.9 增强：详情面板/全部已读常驻/清空已读/左滑删除）
// 交互对标主流：点消息 → 弹底部详情面板（不再一点就跳转），面板内〔去处理〕才标已读+跳转；
// 未读消息不可左滑删（防误删漏看），只留"清空已读"批量出口；
// 进入与返回时刷新未读数（联动 TabBar 角标 store）。
// v2.12.0 列表统一改造：状态 chips（全部/未读/已读）+ 长按上下文菜单（已读/删除/多选）
//   + 多选批量条（标已读+删除双动作）——多选模式内删除是显式操作，允许含未读
// RN 约束：仅 flex 布局、无 fixed/vh（覆盖层用 absolute）、Text 包裹、lineHeight 数值。
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import Icon from '../../components/Icon'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { useNotificationStore } from '../../stores/notification'
import PageLayout from '../../platforms/PageLayout'
import LoginGuide from '../../components/LoginGuide'
import NavBar from '../../components/NavBar'
import SwipeCell, { type SwipeCellAction } from '../../components/SwipeCell'
import ListChips from '../../components/ListKit/ListChips'
import ListActionSheet, { type ListSheetAction } from '../../components/ListKit/ListActionSheet'
import BatchBar from '../../components/ListKit/BatchBar'
import { useListSelection } from '../../components/ListKit/useListSelection'
import { useLongPressMenu } from '../../components/ListKit/useLongPressMenu'
import { showConfirmDialog } from '../../components/ConfirmDialog'
import {
  getNotifications, markNotificationRead, markAllNotificationsRead,
  deleteNotification, clearReadNotifications, batchMarkRead, batchDeleteNotifications, type SiteNotification
} from '../../services/notification'
// 改动说明（v2.18.0 消息中心两类）：会话（双向）与系统消息（平台单向）并列两个 tab，
// Notification 结构不变，会话数据来自独立的 T1 会话端点
import { getConversations, demandStatusText, type SourcingConversation } from '../../services/sourcing'
import { formatTime } from '../../utils/format'

/** 每页条数 */
const PAGE_SIZE = 20

/** 顶部两类 tab（v2.18.0：系统消息 / 会话） */
const TABS: { key: 'system' | 'chat'; label: string }[] = [
  { key: 'system', label: '系统消息' },
  { key: 'chat', label: '会话' },
]

/** 状态 chips（v2.12.0 同类型数据状态一律 chips） */
const CHIPS = [
  { key: 'all', label: '全部' },
  { key: 'unread', label: '未读' },
  { key: 'read', label: '已读' },
]

// 编译期配置：禁用外层 ScrollView，滚动由页内 ScrollView 统一提供（滚动区规范）
definePageConfig({ disableScroll: true })

/** 通知类型对应的图标（仅用项目内已验证存在的 lucide 名） */
function typeIcon(type: string): string {
  if (type === 'merchant_approved') return 'check'
  if (type === 'merchant_rejected') return 'x'
  if (type === 'nomination_accepted') return 'user-plus'
  // v1.6.0 寻货通知：匹配寻货/应答/选定等一律 sourcing 类型
  if (type === 'sourcing') return 'search'
  // v1.0.1 评价系统：举报处理结果
  if (type === 'review_report_handled') return 'star'
  return 'bell'
}

/** 消息中心页 */
export default function NotificationsPage() {
  const t = useTheme()
  const fs = useFs()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const fetchUnread = useNotificationStore((s) => s.fetchUnread)

  const [items, setItems] = useState<SiteNotification[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  // 详情面板目标消息（null=收起）
  const [detail, setDetail] = useState<SiteNotification | null>(null)
  // 左滑互斥：同一时刻只允许一行展开
  const [openedId, setOpenedId] = useState<string | null>(null)
  // v2.12.0 状态 chips + 长按菜单目标 + 多选模式
  const [chip, setChip] = useState('all')
  // v2.18.0 消息中心两类：tab=system（站内信）/ chat（T1 会话）
  const [tab, setTab] = useState<'system' | 'chat'>('system')
  const [convs, setConvs] = useState<SourcingConversation[]>([])
  const [sheetFor, setSheetFor] = useState<SiteNotification | null>(null)
  // 长按菜单走"松手才弹"安全封装（RN 按住即 setState 会触发 UI 队列竞态崩溃）
  const menuHandlers = useLongPressMenu<SiteNotification>(setSheetFor)
  const sel = useListSelection()

  const hasUnread = items.some((n) => !n.isRead)
  const hasRead = items.some((n) => n.isRead)

  /** 拉取指定页；append=true 时追加（加载更多） */
  const load = async (p: number, append: boolean) => {
    if (!isLoggedIn) return
    setLoading(true)
    try {
      const r = await getNotifications({ page: p, pageSize: PAGE_SIZE })
      setItems((prev) => (append ? [...prev, ...(r?.items ?? [])] : r?.items ?? []))
      setTotal(r?.totalCount ?? 0)
      setPage(p)
    } catch { /* 拉取失败保持当前列表 */ } finally {
      setLoading(false)
    }
  }

  useDidShow(() => {
    void load(1, false)
    void fetchUnread()
    // 会话 tab 数据（失败降级空列表，不阻断站内信）
    void getConversations().then((r) => setConvs(r.items))
  })

  /** 进入某会话（T1：绑定寻货单 × 商户） */
  const goChat = (c: SourcingConversation) => {
  Taro.navigateTo({ url: `/pages/discover/chat?demandId=${c.demandId}&merchantId=${c.merchantId}` })
}

  /** 点消息行：弹详情面板；未读即标已读（主流"打开即读"，不依赖后续跳转） */
  const onTapItem = async (n: SiteNotification) => {
    setDetail(n)
    if (!n.isRead) {
      try {
        await markNotificationRead(n.id)
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)))
        setDetail((d) => (d && d.id === n.id ? { ...d, isRead: true } : d))
        void fetchUnread()
      } catch { /* 标记失败不阻断看详情 */ }
    }
  }

  /** 详情面板〔去处理〕：按业务类型跳转（关闭面板由调用侧处理） */
  const onGoHandle = (n: SiteNotification) => {
    setDetail(null)
    if (n.bizType === 'nomination') Taro.navigateTo({ url: '/pages/merchant/apply' })
    else if (n.bizType === 'merchant') Taro.navigateTo({ url: '/pages/merchant/index' })
    // v1.6.0 深链修复：寻货通知（匹配寻货/应答/选定/关闭）跳寻货详情
    else if (n.bizType === 'sourcing_demand' && n.bizId) Taro.navigateTo({ url: `/pages/discover/detail?id=${n.bizId}` })
  }

  /** 全部已读（v1.7.9 常驻显示，无未读时置灰不可点） */
  const onReadAll = async () => {
    if (!hasUnread) return
    try {
      await markAllNotificationsRead()
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })))
      void fetchUnread()
      Taro.showToast({ title: '已全部标为已读', icon: 'none' })
    } catch {
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  /** 清空已读（确认框；未读保留） */
  const onClearRead = async () => {
    if (!hasRead) {
      Taro.showToast({ title: '暂无已读消息', icon: 'none' })
      return
    }
    const ok = await showConfirmDialog({
      title: '清空已读消息',
      content: '删除所有已读消息，未读消息不受影响。',
      confirmText: '清空',
      confirmColor: t.danger
    })
    if (!ok) return
    try {
      await clearReadNotifications()
      setItems((prev) => prev.filter((x) => !x.isRead))
      setTotal((n) => Math.max(0, n - items.filter((x) => x.isRead).length))
      Taro.showToast({ title: '已清空已读', icon: 'none' })
    } catch {
      Taro.showToast({ title: '操作失败', icon: 'none' })
    }
  }

  /** 左滑删除单条（确认框；仅已读行可滑删） */
  const onDelete = async (n: SiteNotification) => {
    setOpenedId(null)
    const ok = await showConfirmDialog({
      title: '删除消息',
      content: `删除「${n.title}」？删除后不可恢复。`,
      confirmText: '删除',
      confirmColor: t.danger
    })
    if (!ok) return
    try {
      await deleteNotification(n.id)
      setItems((prev) => prev.filter((x) => x.id !== n.id))
      setTotal((t2) => Math.max(0, t2 - 1))
    } catch {
      Taro.showToast({ title: '删除失败', icon: 'none' })
    }
  }

  /** v2.12.0 批量标已读（多选模式） */
  const onBatchRead = async () => {
    const ids = sel.selected
    const n = await batchMarkRead(ids)
    if (n > 0) {
      setItems((prev) => prev.map((x) => (ids.includes(x.id) ? { ...x, isRead: true } : x)))
      void fetchUnread()
      Taro.showToast({ title: `已标 ${n} 条已读`, icon: 'none' })
    }
    sel.reset()
  }

  /** v2.12.0 批量删除（多选模式；显式操作允许含未读） */
  const onBatchDelete = async () => {
    const ids = sel.selected
    const ok = await showConfirmDialog({
      title: '删除消息',
      content: `确认删除选中的 ${ids.length} 条消息？删除后不可恢复。`,
      confirmText: '删除',
      confirmColor: t.danger
    })
    if (!ok) return
    const n = await batchDeleteNotifications(ids)
    if (n > 0) {
      setItems((prev) => prev.filter((x) => !ids.includes(x.id)))
      setTotal((t2) => Math.max(0, t2 - n))
      void fetchUnread()
    }
    sel.reset()
  }

  // v2.12.0 长按上下文菜单：未读=标已读+多选；已读=删除+多选
  const sheetActions: ListSheetAction[] = sheetFor
    ? sheetFor.isRead
      ? [
        { key: 'delete', label: '删除', danger: true, icon: 'trash-2', onPress: () => void onDelete(sheetFor) },
        { key: 'multi', label: '多选', icon: 'list-checks', onPress: () => sel.enter(sheetFor.id) },
      ]
      : [
        { key: 'read', label: '标为已读', icon: 'mail-check', onPress: () => void onTapItem(sheetFor) },
        { key: 'multi', label: '多选', icon: 'list-checks', onPress: () => sel.enter(sheetFor.id) },
      ]
    : []

  const hasMore = items.length < total
  // 状态 chips 过滤（本地过滤已加载分页；未读=无 isRead）
  const shown = items.filter((n) => (chip === 'all' ? true : chip === 'unread' ? !n.isRead : n.isRead))

  return (
    <PageLayout nav={<NavBar title='消息中心' showBack rightSlot={
      // 改动说明（v1.7.9）："全部已读"从条件渲染改常驻（无未读置灰），加"清空已读"批量出口——
      //   原"有未读才出现"太隐蔽，用户找不到操作入口
      isLoggedIn && tab === 'system' ? (
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ ...fs(13), color: hasRead ? t.primaryText : t.textTertiary }} onClick={() => void onClearRead()}>清空已读</Text>
          <Text style={{ ...fs(13), color: hasUnread ? t.primaryText : t.textTertiary, marginLeft: 14 }} onClick={() => void onReadAll()}>全部已读</Text>
        </View>
      ) : null
    } />}
    // 改动说明（v1.7.19 weapp 适配）：页内 ScrollView 移除（PageLayout 统一滚动），触底加载走 onEndReached
    onEndReached={() => { if (hasMore && !loading) void load(page + 1, true) }}
    overlay={<ListActionSheet visible={!!sheetFor} title={sheetFor ? sheetFor.title : undefined} actions={sheetActions} onClose={() => setSheetFor(null)} />}
  >
      <View>
        {/* 改动说明（v2.18.0 消息中心两类）：系统消息（平台单向）/ 会话（双向 T1）顶部两 tab，
            总未读=站内信未读 + 会话未读（会话 tab 上带未读汇总角标） */}
        <View style={{ display: 'flex', flexDirection: 'row', paddingLeft: 16, paddingRight: 16, paddingTop: 12 }}>
          {TABS.map((x) => {
            const active = tab === x.key
            const chatUnread = convs.reduce((s, c) => s + (c.unreadCount || 0), 0)
            return (
              <View
                key={x.key}
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 14, paddingTop: 7, paddingBottom: 7, borderRadius: 16, backgroundColor: active ? t.primaryLight : t.bgInput, marginRight: 10 }}
                onClick={() => setTab(x.key)}
              >
                <Text style={{ ...fs(13), color: active ? t.primary : t.textSecondary, fontWeight: active ? '600' : '400' }}>{x.label}</Text>
                {x.key === 'chat' && chatUnread > 0 ? (
                  <View style={{ minWidth: 16, height: 16, borderRadius: 8, backgroundColor: t.danger, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingLeft: 4, paddingRight: 4, marginLeft: 6 }}>
                    <Text style={{ ...fs(10), color: '#FFFFFF' }}>{chatUnread}</Text>
                  </View>
                ) : null}
              </View>
            )
          })}
        </View>
        {tab === 'chat' ? (
          <View style={{ padding: 16 }}>
            {convs.length === 0 ? (
              <View style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 60 }}>
                <Icon name='message-circle' size={40} color={t.textTertiary} />
                <Text style={{ ...fs(14), color: t.textTertiary, marginTop: 12 }}>暂无会话</Text>
                <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 6 }}>在寻货详情/我的寻货/应答记录里点"会话"即可沟通</Text>
              </View>
            ) : (
              convs.map((c) => (
                <View
                  key={c.conversationId}
                  style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', backgroundColor: t.bgCard, borderRadius: 12, padding: 14, marginBottom: 10 }}
                  onClick={() => goChat(c)}
                >
                  <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.primaryLight, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                    <Icon name='message-circle' size={18} color={t.primary} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                      <Text style={{ ...fs(15), color: t.textPrimary, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                        {c.counterpartyName || (c.role === 'publisher' ? '商户' : '需求方')}
                      </Text>
                      {c.demandStatus != null ? <Text style={{ ...fs(11), color: t.textTertiary }}>{demandStatusText(c.demandStatus)}</Text> : null}
                    </View>
                    <Text style={{ ...fs(13), color: t.textSecondary, marginTop: 4 }} numberOfLines={1}>
                      {c.lastMessagePreview || `寻货 ${c.partNumber || ''}`}
                    </Text>
                    <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 6 }}>{c.lastMessageAt ? formatTime(c.lastMessageAt) : '暂无消息'}</Text>
                  </View>
                  {c.unreadCount > 0 ? (
                    <View style={{ minWidth: 18, height: 18, borderRadius: 9, backgroundColor: t.danger, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingLeft: 5, paddingRight: 5 }}>
                      <Text style={{ ...fs(10), color: '#FFFFFF' }}>{c.unreadCount}</Text>
                    </View>
                  ) : <Icon name='chevron-right' size={16} color={t.textTertiary} />}
                </View>
              ))
            )}
          </View>
        ) : (
        <View style={{ padding: 16 }}>
          {!isLoggedIn ? (
            <LoginGuide icon='bell' text='登录后可查看消息' />
          ) : items.length === 0 && !loading ? (
            <View style={{ display: 'flex', alignItems: 'center', paddingTop: 60 }}>
              <Icon name='bell' size={40} color={t.textTertiary} />
              <Text style={{ ...fs(14), color: t.textTertiary, marginTop: 12 }}>暂无消息</Text>
            </View>
          ) : (
            <>
              {/* v2.12.0 状态 chips（有数据才出） */}
              {items.length > 0 && <View style={{ marginBottom: 10 }}><ListChips items={CHIPS} active={chip} onChange={setChip} /></View>}
              {shown.length === 0 && (
                <View style={{ display: 'flex', alignItems: 'center', paddingTop: 40 }}>
                  <Text style={{ ...fs(13), color: t.textTertiary }}>该状态下暂无消息</Text>
                </View>
              )}
              {shown.map((n) => {
                // 改动说明（v1.7.9）：已读行左滑出"删除"；未读行不给滑删（防误删漏看，主流口径）
                const actions: SwipeCellAction[] = n.isRead && !sel.selectMode
                  ? [{ key: 'delete', label: '删除', color: '#FFFFFF', bg: t.danger, onPress: () => void onDelete(n) }]
                  : []
                const checked = sel.selected.includes(n.id)
                const card = (
                  <View
                    style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start', backgroundColor: t.bgCard, borderRadius: 12, padding: 14 }}
                    {...menuHandlers(n, !sel.selectMode)}
                    onClick={() => {
                      if (sel.selectMode) { sel.toggle(n.id); return }
                      void onTapItem(n)
                    }}
                  >
                    {/* 多选模式勾选框 */}
                    {sel.selectMode && (
                      <View style={{ width: 20, height: 20, borderRadius: 10, borderStyle: 'solid', borderWidth: 1, borderColor: checked ? t.primary : t.textTertiary, backgroundColor: checked ? t.primary : 'transparent', alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center', marginRight: 8, marginTop: 8 }}>
                        {checked ? <Icon name='check' size={13} color='#FFFFFF' /> : null}
                      </View>
                    )}
                    <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.primaryLight, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                      <Icon name={typeIcon(n.type)} size={18} color={t.primary} />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                        {/* 未读圆点：RN 用数值宽高小圆 View */}
                        {!n.isRead && (
                          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.danger, marginRight: 6 }} />
                        )}
                        <Text style={{ ...fs(15), color: t.textPrimary, fontWeight: '600', flex: 1 }} numberOfLines={1}>{n.title}</Text>
                      </View>
                      <Text style={{ ...fs(13), color: t.textSecondary, marginTop: 4 }} numberOfLines={2}>{n.body}</Text>
                      <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 6 }}>{formatTime(n.createdAt)}</Text>
                    </View>
                    {!sel.selectMode ? <Icon name='chevron-right' size={16} color={t.textTertiary} /> : null}
                  </View>
                )
                return sel.selectMode ? (
                  <View key={n.id} style={{ marginBottom: 10 }}>
                    {card}
                  </View>
                ) : (
                  <SwipeCell
                    key={n.id}
                    actions={actions}
                    opened={openedId === n.id}
                    onOpenChange={(o) => setOpenedId(o ? n.id : null)}
                    radius={12}
                    containerStyle={{ marginBottom: 10 }}
                  >
                    {card}
                  </SwipeCell>
                )
              })}
              {/* v2.12.0 多选批量条：标已读（次）+删除（主红） */}
              <BatchBar visible={sel.selectMode} count={sel.count} actionLabel="删除" secondaryLabel="标为已读" onAction={() => void onBatchDelete()} onSecondary={() => void onBatchRead()} onExit={sel.exit} />
            </>
          )}
          {loading && (
            <View style={{ display: 'flex', alignItems: 'center', padding: 10 }}>
              <Text style={{ ...fs(12), color: t.textTertiary }}>加载中…</Text>
            </View>
          )}
        </View>
        )}
      </View>

      {/* v2.12.0 长按上下文菜单：已移至 PageLayout overlay 根层插槽（RN fixed 非法致崩根治） */}

      {/* 消息详情面板（v1.7.9，自绘覆盖层 absolute 于页面根，与成员详情面板同款）
          改动说明：点行不再直接跳转商户页——先看详情，〔去处理〕才跳转（主流消息中心交互） */}
      {detail && (
        <View
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' }}
          onClick={() => setDetail(null)}
        >
          <View
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.bgPage, paddingTop: 18, paddingLeft: 16, paddingRight: 16, paddingBottom: 30, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
            onClick={process.env.TARO_ENV === 'rn' ? undefined : (e) => e?.stopPropagation?.()}
          >
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryLight, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <Icon name={typeIcon(detail.type)} size={20} color={t.primary} />
              </View>
              <Text style={{ ...fs(17), color: t.textPrimary, fontWeight: '700', flex: 1, marginLeft: 10 }}>{detail.title}</Text>
              <Text style={{ ...fs(13), color: t.textTertiary }} onClick={() => setDetail(null)}>关闭</Text>
            </View>
            <Text style={{ ...fs(15), color: t.textPrimary, marginTop: 14 }}>{detail.body}</Text>
            <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 10 }}>{formatTime(detail.createdAt)}</Text>
            <View style={{ display: 'flex', flexDirection: 'row', marginTop: 20 }}>
              <View
                style={{ flex: 1, height: 44, borderRadius: 22, backgroundColor: t.bgInput, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}
                onClick={() => setDetail(null)}
              >
                <Text style={{ ...fs(15), color: t.textPrimary }}>知道了</Text>
              </View>
              {detail.bizType === 'merchant' || detail.bizType === 'nomination' || detail.bizType === 'sourcing_demand' ? (
                <View
                  style={{ flex: 1, height: 44, borderRadius: 22, backgroundColor: t.primary, alignItems: 'center', display: 'flex', flexDirection: 'column', justifyContent: 'center', marginLeft: 12 }}
                  onClick={() => onGoHandle(detail)}
                >
                  <Text style={{ ...fs(15), color: '#FFFFFF', fontWeight: '600' }}>去处理</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      )}
    </PageLayout>
  )
}
