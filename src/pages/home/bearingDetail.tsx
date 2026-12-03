// 轴承详情页：基本信息 + 参数 + 在售商家 + 替代品。收藏/纠错为登录门槛（未登录提示）。
// 数据来自 BFF public 端点：/bearings/{id}、/bearings/{id}/merchants、/bearings/{id}/interchanges。
// v1.6.0 搜索寻货联动：查到不等于结束——在售认证商家可「邀请」（预勾选该家），底部「发布寻货」预填 bearingId；
//   参数来源为互联网时标「仅供参考」；新增「分享货源」（分享"谁家真实有货"引流回平台）。
// v1.8.0 公开/邀请：按钮统一「发布寻货」（公开/邀请在发布页二选一），在售认证家数改由说明行承载，
//   未认证在售归"其他在售·仅供参考"段（只读不导流），让"在售"与"可邀请"的差别可见。
// 改动说明（v1.8.5 详情页动作区重排）：商家卡内不再塞主按钮，底部独立动作卡按"主行动 + 次行动"分两层——
//   通栏「寻这个型号」在上，收藏/分享货源/纠错三等分在下；互联网来源商家号码原样展示并可点击拨号。
import { useState } from 'react'
import CorrectionSheet from '../../components/CorrectionSheet'
import { View, Text } from '@tarojs/components'
import Taro, { useRouter, useDidShow } from '@tarojs/taro'
import Icon from '../../components/Icon'
import { showConfirmDialog } from '../../components/ConfirmDialog'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useShareMessage } from '../../hooks/useShareMessage'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import ShareButton from '../../components/ShareButton'
import { useAuthStore } from '../../stores/auth'
import { setObject } from '../../utils/storage'
import { checkFavorite, toggleFavorite, recordBearingView } from '../../services/user'
import {
  getBearingDetail, getBearingMerchants, getBearingInterchanges, interchangeTone, isReferenceSource,
  type BearingDetail, type BearingMerchant, type Interchange
} from '../../services/bearing'
import MediaImage from '../../components/MediaImage'
// 改动说明（v1.7.62 徽章统一）：等级徽章改由 MerchantBadge 组件统一渲染（含互联网来源口径），
//   本页不再直接引用牌级色带与中文名映射
import MerchantBadge from '../../components/MerchantBadge'
import { formatPriceText } from '../../utils/format'
// 改动说明（v1.8.5）：互联网来源商家的公开号码支持一键拨号，平台/小程序/H5/RN 分支封装在 phone 工具里
import { callPhone } from '../../utils/phone'
import { openMerchant } from '../../utils/merchantNav'
import './bearingDetail.scss'

/** 发布寻货预填 storage 键（轴承详情 → 发布页跨页传参，RN 兼容的异步存取对象） */
const PREFILL_KEY = 'sourcing_publish_prefill'

// 报价新鲜度（v1.59.22）：UTC 时间转「今天/昨天/N 天前」，超过 30 天显示月日，避免长英文日期占位
function priceAge(utc?: string | null): string {
  if (!utc) return ''
  const diff = Date.now() - new Date(utc).getTime()
  if (!isFinite(diff) || diff < 0) return '刚刚'
  const days = Math.floor(diff / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 30) return `${days} 天前`
  const d = new Date(utc)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

export default function BearingDetailPage() {
  const router = useRouter()
  const id = router.params.id || ''
  // v1.6.0 分享落地：view=supply 时"货源视角"——在售认证商家置顶、参数退居次位

  const supplyView = router.params.view === 'supply'
  const t = useTheme()
  const fs = useFs()

  const [detail, setDetail] = useState<BearingDetail | null>(null)
  const [merchants, setMerchants] = useState<BearingMerchant[]>([])
  const [interchanges, setInterchanges] = useState<Interchange[]>([])
  // 登录态由订阅 auth store（access 只存内存，旧写法恒判未登录）
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const [isFav, setIsFav] = useState(false)
  const [correctVisible, setCorrectVisible] = useState(false)
  // 改动说明（品牌与类型资料完善）：资料卡默认收起，点击标题行就地展开，避免长文本挤压正文
  const [brandOpen, setBrandOpen] = useState(false)
  const [typeOpen, setTypeOpen] = useState(false)

  /** 认证商家（可信数据：可询价、计入"真实有货"家数） */
  const verifiedMerchants = merchants.filter((m) => m.isVerified)
  /** 其他在售商家（未认证：仅供参考、只读不导流） */
  const otherMerchants = merchants.filter((m) => !m.isVerified)
  /** 认证商家数（分享文案/数显用） */
  const verifiedCount = verifiedMerchants.length

  // v1.6.0 微信/抖音小程序原生分享内容（H5 由框架注入；RN 平台不支持，包装内静默跳过）
  useShareMessage(() => ({
    title: `${detail?.partNumber || ''}${detail?.brandName ? ' · ' + detail.brandName : ''} · ${verifiedCount}家认证商家真实有货`,
    path: `/pages/home/bearingDetail?id=${id}&view=supply`,
  }))

  useDidShow(() => {
    if (!id) return
    getBearingDetail(id).then(setDetail).catch(() => {})
    getBearingMerchants(id).then(r => setMerchants(r?.items || [])).catch(() => {})
    getBearingInterchanges(id).then(setInterchanges).catch(() => {})
    // 收藏状态回显 + 浏览上报（仅登录时；上报尽力而为失败静默）
    if (isLoggedIn) {
      checkFavorite(id).then(setIsFav).catch(() => setIsFav(false))
      recordBearingView(id)
    } else {
      setIsFav(false)
    }
  })

  // 未登录统一提示（收藏/关注/纠错等登录门槛动作复用）
  const requireLogin = () => {
    showConfirmDialog({ title: '提示', content: '该功能需登录后使用', confirmText: '去登录' }).then((ok) => {
      if (ok) Taro.navigateTo({ url: '/pages/auth/login' })
    })
  }

  // 收藏/取消收藏切换（成功后翻转本地状态，失败提示原因）
  const handleFavorite = async () => {
    if (!isLoggedIn) return requireLogin()
    const res = await toggleFavorite(id, isFav).catch(() => null)
    if (res?.success) {
      setIsFav(!isFav)
      Taro.showToast({ title: isFav ? '已取消收藏' : '已收藏', icon: 'none' })
    } else {
      Taro.showToast({ title: res?.message || '操作失败，请稍后重试', icon: 'none' })
    }
  }
  const handleCorrect = () => { if (!isLoggedIn) return requireLogin(); setCorrectVisible(true) }
  // 改动说明：商家行跳转统一走 openMerchant——自己名下商户直接进经营工作台，其他商家进公开主页
  const goMerchant = (mid: string) => void openMerchant(mid)
  const goBearing = (bid: string) => Taro.navigateTo({ url: `/pages/home/bearingDetail?id=${bid}` })

  /**
   * 发布寻货（公开，默认）：预填型号/品牌/bearingId 后跳发布页（发布页再选公开/邀请）。
   * 登录门槛——查到→进一步联系（寻货）属注册功能。
   * 改动说明（v1.8.0 公开/邀请）：原预填 targetMerchantId=null 改为 visibility=0（公开侧），
   *   邀请与否交给发布页选择，详情页只负责"带着轴承上下文进入发布"。
   */
  const handleCreateDemand = () => {
    if (!isLoggedIn) return requireLogin()
    void setObject(PREFILL_KEY, {
      partNumber: detail?.partNumber || '',
      brand: detail?.brandName || '',
      bearingId: id,
      visibility: 0,
    })
    Taro.navigateTo({ url: '/pages/discover/publish' })
  }

  /**
   * 邀请本商家（原"询价"）：仅对认证商家开放（行动门），预填 bearingId + 邀请 + 只勾选该商家后跳发布页。
   * 改动说明（v1.8.0 公开/邀请）：由"定向询价单商户"改为"邀请 + 预勾选这一家"，
   *   发布页收件人清单里仅勾该家，用户可再增勾其他在售认证商家。
   */
  const handleInvite = (m: BearingMerchant) => {
    if (!isLoggedIn) return requireLogin()
    void setObject(PREFILL_KEY, {
      partNumber: detail?.partNumber || '',
      brand: detail?.brandName || '',
      bearingId: id,
      visibility: 1,
      invitedMerchantIds: [m.merchantId],
    })
    Taro.navigateTo({ url: '/pages/discover/publish' })
  }

  /** 基本参数卡（含参数来源标注；人工校对不标，互联网三源标"仅供参考"） */
  const specCard = (
    <View className='bd-card' style={{ backgroundColor: t.bgCard }}>
      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text className='bd-card-title' style={{ ...fs(15), color: t.textPrimary }}>基本参数</Text>
        {isReferenceSource(detail?.dataSource) ? (
          <Text style={{ ...fs(11), color: t.textTertiary }}>参数来源：互联网 · 仅供参考</Text>
        ) : null}
      </View>
      <View className='bd-spec-row'>
        <Text className='bd-spec-k' style={{ ...fs(13), color: t.textTertiary }}>内径 d</Text>
        <Text className='bd-spec-v' style={{ ...fs(13), color: t.textPrimary }}>{detail?.innerDiameter ?? '—'} mm</Text>
      </View>
      <View className='bd-spec-row'>
        <Text className='bd-spec-k' style={{ ...fs(13), color: t.textTertiary }}>外径 D</Text>
        <Text className='bd-spec-v' style={{ ...fs(13), color: t.textPrimary }}>{detail?.outerDiameter ?? '—'} mm</Text>
      </View>
      <View className='bd-spec-row'>
        <Text className='bd-spec-k' style={{ ...fs(13), color: t.textTertiary }}>宽度 B</Text>
        <Text className='bd-spec-v' style={{ ...fs(13), color: t.textPrimary }}>{detail?.width ?? '—'} mm</Text>
      </View>
      {detail?.weight != null && (
        <View className='bd-spec-row'>
          <Text className='bd-spec-k' style={{ ...fs(13), color: t.textTertiary }}>重量</Text>
          <Text className='bd-spec-v' style={{ ...fs(13), color: t.textPrimary }}>{detail.weight} kg</Text>
        </View>
      )}
      {detail?.brandCountry ? (
        <View className='bd-spec-row'>
          <Text className='bd-spec-k' style={{ ...fs(13), color: t.textTertiary }}>品牌产地</Text>
          <Text className='bd-spec-v' style={{ ...fs(13), color: t.textPrimary }}>{detail.brandCountry}</Text>
        </View>
      ) : null}
    </View>
  )

  /**
   * 商家行：认证商家带「已认证」徽标并可「邀请」（定向寻货，行动门）；
   * 未认证商家只展示、不导流（归"其他在售·仅供参考"后段）。
   * 改动说明（v1.8.5）：互联网来源商家的公开电话从行内文字改成独立可点药丸（一键拨号），
   *   与左侧"进商家详情"区域拆成兄弟节点，规避 RN 无 stopPropagation 的嵌套点击问题。
   */
  const merchantRow = (m: BearingMerchant) => (
    <View key={m.merchantId} className='bd-merchant'>
      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
        {/*
          修 bug（v1.7.42）：原结构是"整行可点 + 内部邀请按钮 e.stopPropagation()"，
          RN 端 Taro 的点击事件由 PanResponder 派发、事件对象没有 stopPropagation，
          点邀请即抛 "undefined is not a function" 崩溃。改为结构与事件都不嵌套：
          左侧可点区域（头像 + 主体 + 箭头）与右侧邀请按钮为兄弟节点，无需阻止冒泡
        */}
        <View
          style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 }}
          onClick={() => goMerchant(m.merchantId)}
        >
          {/* v1.7.56 商家实拍图：有图显示该商家自己的货（认货），无图保留店铺图标（型号主图已在页顶） */}
          {m.coverImageUrl ? (
            <MediaImage
              url={m.coverImageUrl}
              className='bd-list-avatar'
              mode='aspectFill'
              fallback={
                <View className='bd-list-avatar' style={{ backgroundColor: t.primaryLight }}>
                  <Icon name="store" size={18} color={t.primary} />
                </View>
              }
            />
          ) : (
            <View className='bd-list-avatar' style={{ backgroundColor: t.primaryLight }}>
              <Icon name="store" size={18} color={t.primary} />
            </View>
          )}
          <View className='bd-list-main'>
            {/*
              改动说明（长名称重叠修复 v2）：上一版给名称行加了 flexWrap 并靠 flexShrink 收缩，
              小程序（CSS flex）正常，RN 仍断两行且徽章溢出——Yoga 在换行容器里按子节点内容
              宽度排线，不会按 flexShrink 重新测量文本，numberOfLines 也随之失效。
              改为与搜索页商家行一致的 nowrap 行：名称收缩单行省略，徽章固定宽度不参与收缩
            */}
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
              <Text className='bd-list-name' style={{ ...fs(15), color: t.textPrimary, flexShrink: 1 }} numberOfLines={1}>{m.merchantName}</Text>
              {/* v1.6.0 数据可信联动：认证商家徽标（可信信号；询价行动门依据） */}
              {m.isVerified ? (
                <Text style={{ ...fs(10), color: t.primary, borderStyle: 'solid', borderWidth: 1, borderColor: t.primary, borderRadius: 4, paddingLeft: 4, paddingRight: 4, marginLeft: 6, flexShrink: 0 }}>已认证</Text>
              ) : null}
              {/* 改动说明（v1.7.62 徽章统一）：等级徽章统一走 MerchantBadge——
                  互联网来源出「互联网」一枚描边标签，其余按牌级出实心彩牌，
                  不再与「普通」并列（原「普通彩牌 + 互联网数据描边」两枚造成拥挤） */}
              <MerchantBadge rank={m.grade ?? 0} isInternetSource={m.isInternetSource} />
              {/* v2.3.0 商城置顶卡：置顶商家角标 */}
              {m.isPinned ? (
                <Text style={{ ...fs(10), color: '#FFFFFF', backgroundColor: '#F59E0B', borderRadius: 4, paddingLeft: 5, paddingRight: 5, marginLeft: 6, flexShrink: 0 }}>置顶</Text>
              ) : null}
              {/* 改动说明（v1.0.0 评价系统）：在售行显示星级，是买家选人的关键依据；v1.0.1 补星形数量 */}
              {(m.ratingCount ?? 0) > 0 && m.ratingAverage ? (
                <Text style={{ ...fs(11), color: '#F59E0B', marginLeft: 6, flexShrink: 0 }} numberOfLines={1}>
                  {`${'★'.repeat(Math.round(m.ratingAverage))}${'☆'.repeat(5 - Math.round(m.ratingAverage))} ${m.ratingAverage.toFixed(1)}`}
                </Text>
              ) : null}
              {m.saleState === 2 ? (
                <Text style={{ ...fs(10), color: '#FFFFFF', backgroundColor: t.warning, borderRadius: 4, paddingLeft: 5, paddingRight: 5, marginLeft: 6, flexShrink: 0 }}>{m.restockEta ? '补货中·' + m.restockEta : '补货中'}</Text>
              ) : null}
            </View>
          </View>
          <Icon name="chevron_right" size={18} color={t.textTertiary} />
        </View>
        {/* 邀请（v1.8.0 公开/邀请，原"询价"）——仅认证商家开放（行动门）；非认证只展示不导流 */}
        {/* 改动说明（v1.7.54 邀请候选口径）：改用服务端 invitable（认证 + 生效 + 未软删），
            停用/软删商家的邀请必然被服务端拒绝，入口不再展示以免用户走到死路 */}
        {m.isVerified && m.invitable !== false ? (
          <View
            style={{ paddingLeft: 12, paddingRight: 12, paddingTop: 6, paddingBottom: 6, borderRadius: 14, backgroundColor: t.primaryLight, marginLeft: 8 }}
            onClick={() => handleInvite(m)}
          >
            <Text style={{ ...fs(12), color: t.primary }}>邀请</Text>
          </View>
        ) : null}
      </View>
      {/* 改动说明（v1.59.22 对比视图）：报价/库存/起订量三列等宽并列，便于同型号跨商家横向比较；空值显示破折号 */}
      {(m.price || m.stockDescription || m.minOrderDescription) ? (
        <View style={{ display: 'flex', flexDirection: 'row', marginTop: 6 }}>
          {[
            { label: '报价', value: m.price ? formatPriceText(m.price) : '—' },
            { label: '库存', value: m.stockDescription || '—' },
            { label: '起订', value: m.minOrderDescription || '—' }
          ].map((col) => (
            <View key={col.label} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <Text style={{ ...fs(11), color: t.textTertiary }}>{col.label}</Text>
              <Text style={{ ...fs(12), color: t.textSecondary, marginTop: 2 }} numberOfLines={1}>{col.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {/* 改动说明（v1.59.22）：报价更新时间与电话同排——电话仍只对互联网来源下发 */}
      {(m.priceUpdatedAt || m.contactPhone) ? (
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
          <Text style={{ ...fs(11), color: t.textTertiary, flex: 1 }}>
            {m.priceUpdatedAt ? `报价更新于 ${priceAge(m.priceUpdatedAt)}` : ''}
          </Text>
          {m.contactPhone ? (
            <View className='bd-phone' style={{ backgroundColor: t.bgInput }} onClick={() => callPhone(m.contactPhone!)}>
              <Icon name="phone" size={12} color={t.primary} />
              <Text style={{ ...fs(12), color: t.primary, marginLeft: 4 }}>{m.contactPhone}</Text>
            </View>
          ) : null}
        </View>
      ) : null}    </View>
  )

  /**
   * 在售商家卡（货源）：认证商家在前（可信、可询价），未认证归后段"仅供参考"（只读）；
   * 标题用"N 家认证商家真实有货"取代中性的"在售商家"，让"在售"与"可询价"的差别可见
   */
  const merchantsCard = (
    <View className='bd-card' style={{ backgroundColor: t.bgCard }}>
      <Text className='bd-card-title' style={{ ...fs(15), color: t.textPrimary }}>
        {verifiedCount > 0 ? `${verifiedCount} 家认证商家真实有货` : `在售商家（${merchants.length}）`}
      </Text>
      {merchants.length === 0 && <Text className='bd-empty' style={{ ...fs(13), color: t.textTertiary }}>暂无在售商家</Text>}
      {verifiedMerchants.map((m) => merchantRow(m))}
          {/* v1.7.0 数据可信联动：未认证在售归"仅供参考"分段（标灰口径、不提供询价），与认证商家可信段分开 */}
          {/* 改动说明（v1.7.60 互联网数据展示）：段标题点明"互联网数据"，行内给来源标记与可拨号码 */}
          {otherMerchants.length > 0 ? (
            <>
              <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 10 }}>其他在售 · 仅供参考（未认证商家；标「互联网数据」的为互联网公开数据，未经平台核实）</Text>
          {otherMerchants.map((m) => merchantRow(m))}
        </>
      ) : null}
      {/* 改动说明（v1.59.22）：报价为商家自填文本，统一免责提示，避免被当作平台背书价 */}
      {merchants.length > 0 ? (
        <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 10 }}>
          报价由商家自填，仅供参考，以电话确认为准
        </Text>
      ) : null}
      {/* 改动说明（v1.8.5 动作区重排）：原卡片内"发布寻货 + 分享货源"一行主次失衡，
          主行动与分享一起挪到底部动作卡，本卡只保留商家列表与说明 */}
    </View>
  )

  /**
   * 资料行：有值才渲染（与基本参数同构），空字段不占位
   */
  const infoRow = (label: string, value?: string | null) => (
    value ? (
      <View className='bd-spec-row' key={label}>
        <Text className='bd-spec-k' style={{ ...fs(13), color: t.textTertiary }}>{label}</Text>
        <Text className='bd-spec-v' style={{ ...fs(13), color: t.textPrimary }}>{value}</Text>
      </View>
    ) : null
  )

  /**
   * 可折叠资料卡：标题行点击展开/收起；所有行都为空时整卡不渲染
   */
  const profileCard = (title: string, open: boolean, onToggle: () => void, rows: (JSX.Element | null)[]) => {
    if (!rows.some(Boolean)) return null
    return (
      <View className='bd-card' style={{ backgroundColor: t.bgCard }}>
        <View
          style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          onClick={onToggle}
        >
          <Text className='bd-card-title' style={{ ...fs(15), color: t.textPrimary }}>{title}</Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={t.textTertiary} />
        </View>
        {open && <View>{rows}</View>}
      </View>
    )
  }

  const brandProfile = detail?.brandProfile
  const typeProfile = detail?.typeProfile

  /**
   * 底部常驻操作条（v1.4.26）：收藏 / 分享 / 纠错三个竖排图标 + 主按钮「寻这个型号」。
   * 改成常驻后，在售商家或替代品再多也不用滚到页尾才能操作；页面内容顺序不变。
   * 路径说明文案放在条内顶部一行，随主按钮一起常驻。
   */
  const actionFooter = (
    <View style={{ backgroundColor: t.bgCard, borderTopWidth: 1, borderTopColor: t.border }}>
      <Text
        numberOfLines={1}
        style={{ ...fs(11), color: t.textTertiary, paddingLeft: 12, paddingRight: 12, paddingTop: 6 }}
      >
        {!isLoggedIn
          ? '登录后可寻这个型号，认证商家会收到通知'
          : verifiedCount > 0
            ? `当前 ${verifiedCount} 家认证商家有货：可公开发布，也可只邀请他们报价`
            : '暂无认证商家在售，公开后如有匹配商家会收到通知'}
      </Text>
      <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: 6, paddingRight: 12, paddingTop: 2, paddingBottom: 8 }}>
        <View style={{ width: 52, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: 4, paddingBottom: 4 }} onClick={handleFavorite}>
          <Icon name="heart" size={20} color={isFav ? t.danger : t.textSecondary} />
          <Text style={{ ...fs(11), color: isFav ? t.danger : t.textSecondary, marginTop: 4 }}>{isFav ? '已收藏' : '收藏'}</Text>
        </View>
        <ShareButton
          title={`${detail?.partNumber || ''}${detail?.brandName ? ' · ' + detail.brandName : ''} · ${verifiedCount}家认证商家真实有货，来平台邀请报价`}
          path={`/s/bearing/${id}?view=supply`}
          label="分享"
          color={t.textSecondary}
          column
        />
        <View style={{ width: 52, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: 4, paddingBottom: 4 }} onClick={handleCorrect}>
          <Icon name="edit" size={20} color={t.textSecondary} />
          <Text style={{ ...fs(11), color: t.textSecondary, marginTop: 4 }}>纠错</Text>
        </View>
        <View
          style={{ flex: 1, marginLeft: 8, height: 44, borderRadius: 22, backgroundColor: t.primary, display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}
          onClick={handleCreateDemand}
        >
          <Icon name="search" size={16} color={t.textOnPrimary} />
          <Text style={{ ...fs(15), fontWeight: 'bold', color: t.textOnPrimary, marginLeft: 6 }}>
            {isLoggedIn ? '寻这个型号' : '登录后寻这个型号'}
          </Text>
        </View>
      </View>
    </View>
  )

  return (
    <PageLayout nav={<NavBar title="轴承详情" showBack />} footer={actionFooter}>
      <View className='bd'>
        {/* 头部：图片 + 型号 + 品牌类型 */}
        <View className='bd-hero' style={{ backgroundColor: t.bgCard }}>
          <MediaImage
            url={detail?.image3DUrl || detail?.image2DUrl}
            fallbacks={[detail?.image2DUrl]}
            className='bd-img'
            mode='aspectFit'
            fallback={
              <View className='bd-img-placeholder' style={{ backgroundColor: t.bgInput }}>
                <Icon name="package" size={40} color={t.textTertiary} />
              </View>
            }
          />
          <Text className='bd-part' style={{ ...fs(22), color: t.textPrimary }}>{detail?.partNumber || '—'}</Text>
          {detail?.oldNumber ? <Text className='bd-old' style={{ ...fs(13), color: t.textTertiary }}>旧型号：{detail.oldNumber}</Text> : null}
          <Text className='bd-sub' style={{ ...fs(14), color: t.textSecondary }}>{detail?.bearingType}{detail?.brandName ? ` · ${detail.brandName}` : ''}</Text>
        </View>

        {/* 货源视角（view=supply，来自分享）：在售商家置顶，参数退居次位 */}
        {supplyView ? (
          <>
            {merchantsCard}
            {specCard}
          </>
        ) : (
          <>
            {specCard}
            {merchantsCard}
          </>
        )}

        {/* 改动说明（品牌与类型资料完善）：平台人工维护的品牌资料与类型说明，默认收起 */}
        {profileCard('品牌资料', brandOpen, () => setBrandOpen((v) => !v), [
          infoRow('品牌', brandProfile?.name),
          infoRow('产地', brandProfile?.country),
          infoRow('成立年份', brandProfile?.foundedYear ? `${brandProfile.foundedYear} 年` : null),
          infoRow('母公司', brandProfile?.parentCompany),
          infoRow('官网', brandProfile?.website),
          infoRow('品牌简介', brandProfile?.description),
          infoRow('优势产品', brandProfile?.advantages),
          infoRow('型号后缀', brandProfile?.suffixNotes),
          infoRow('主要应用', brandProfile?.mainApplications),
        ])}

        {profileCard('类型说明', typeOpen, () => setTypeOpen((v) => !v), [
          infoRow('类型', typeProfile?.name),
          infoRow('英文名', typeProfile?.englishName),
          infoRow('简介', typeProfile?.description),
          infoRow('结构特点', typeProfile?.structureFeatures),
          infoRow('载荷特性', typeProfile?.loadCharacteristics),
          infoRow('典型前缀', typeProfile?.typicalPrefixes),
          infoRow('主要应用', typeProfile?.mainApplications),
          infoRow('结构', typeProfile?.isSeparable === true ? '可分离' : typeProfile?.isSeparable === false ? '不可分离' : null),
        ])}

        {/* 替代品（v2.16.0 三级治理：标准等效替代 / 条件替代（需评估） / 仅供参考；含责任提示） */}
        {interchanges.length > 0 && (
          <View className='bd-card' style={{ backgroundColor: t.bgCard }}>
            <Text className='bd-card-title' style={{ ...fs(15), color: t.textPrimary }}>替代品</Text>
            <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 2, marginBottom: 6 }}>替代关系由平台维护；“需评估/仅供参考”档请人工确认工况适配</Text>
            {interchanges.map((it) => {
              const badgeColor = interchangeTone(it.interchangeType, t)
              return (
                <View key={it.id} className='bd-list-row' onClick={() => it.bearingId && goBearing(it.bearingId)}>
                  <View className='bd-list-main'>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                      <Text className='bd-list-name' style={{ ...fs(15), color: t.textPrimary }}>{it.partNumber}</Text>
                      <Text style={{ ...fs(10), color: '#FFFFFF', backgroundColor: badgeColor, borderRadius: 4, paddingLeft: 5, paddingRight: 5, marginLeft: 6 }}>{it.typeLabel}</Text>
                    </View>
                    <Text className='bd-list-sub' style={{ ...fs(12), color: t.textTertiary }}>
                      {it.brandName || '—'} · {it.innerDiameter}×{it.outerDiameter}×{it.width}
                    </Text>
                    {it.remarks ? <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 2 }}>{it.remarks}</Text> : null}
                  </View>
                  <Icon name="chevron_right" size={18} color={t.textTertiary} />
                </View>
              )
            })}
            {/* v2.17.0 替代品字典化：替代关系报告入口——复用纠错表单（字段含"替代关系"），由平台核实后维护 */}
            <View className='bd-list-row' onClick={handleCorrect}>
              <View className='bd-list-main'>
                <Text style={{ ...fs(13), color: t.primary }}>替代关系有误或缺失？点此报告</Text>
              </View>
              <Icon name="edit" size={16} color={t.primary} />
            </View>
          </View>
        )}

      </View>
      <CorrectionSheet visible={correctVisible} targetType='Bearing' targetId={id} onClose={() => setCorrectVisible(false)} />
    </PageLayout>
  )
}
