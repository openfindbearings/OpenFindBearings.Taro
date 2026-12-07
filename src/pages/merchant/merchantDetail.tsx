// 商家主页（v2.6.0 双界面拆分后=纯公开展示界面）：门面+勋章园+商家信息+在售商品+关注/纠错；
// 自家成员管理界面见 pages/merchant/home.tsx（本页仅给成员一条"进入管理"横幅）。
// 数据来自 BFF public 端点：/merchants/{id}（含成员标记/达成数）、/merchants/{id}/bearings。
// 关注/纠错为登录门槛（未登录提示）。
import { useState } from 'react'
import CorrectionSheet from '../../components/CorrectionSheet'
import { View, Text } from '@tarojs/components'
import Taro, { useRouter, useDidShow } from '@tarojs/taro'
import Icon from '../../components/Icon'
import MedalSummary from '../../components/MedalSummary'
import { showConfirmDialog } from '../../components/ConfirmDialog'
import { openMerchant } from '../../utils/merchantNav'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useShareMessage } from '../../hooks/useShareMessage'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import ShareButton from '../../components/ShareButton'
import { useAuthStore } from '../../stores/auth'
import { setObject } from '../../utils/storage'
import { formatPriceText } from '../../utils/format'
// 改动说明（v1.8.5）：互联网来源商家的公开号码原样展示，点击直接唤起拨号
import { callPhone } from '../../utils/phone'
import { checkFollow, toggleFollow, recordMerchantView } from '../../services/user'
import { getMerchantDetail, getMerchantBearings, getMerchantReviews, reportReview, type MerchantDetail, type MerchantBearing, type MerchantReviewItem } from '../../services/merchant'
// 改动说明（v1.0.1 评价系统）：全部评价页入口与举报面板
import ReportSheet from '../../components/ReportSheet'
import { isReviewEnabled } from '../../services/config-api'
import { showTip } from '../../utils/toast'
import MediaImage from '../../components/MediaImage'
// v2.1.0 成就子系统：商家勋章园（B2B 信任信号）
import { getMerchantAchievements, type AchievementWall } from '../../services/achievements'
// 改动说明（v1.7.62 徽章统一）：等级徽章改由 MerchantBadge 统一渲染，
//   本页只保留"枚举名 → 序数"的换算
import { merchantGradeNameToRank } from '../../utils/level'
import MerchantBadge from '../../components/MerchantBadge'
import './merchantDetail.scss'

export default function MerchantDetailPage() {
  const router = useRouter()
  const id = router.params.id || ''
  const t = useTheme()
  const fs = useFs()

  const [detail, setDetail] = useState<MerchantDetail | null>(null)
  // 改动说明（v1.7.42 双徽章并列）：牌级序数（认证是类型、牌级是等级，两者并列展示互不覆盖）
  const merchantRank = detail ? merchantGradeNameToRank(detail.grade) : 0
  const [bearings, setBearings] = useState<MerchantBearing[]>([])
  // v2.1.0 成就子系统：商家勋章园数据（信任信号）
  const [mAch, setMAch] = useState<AchievementWall | null>(null)

  // 勋章园随页刷新（失败静默，信任信号缺失不阻断详情）
  useDidShow(() => {
    if (id) void getMerchantAchievements(id).then((r) => setMAch(r || null)).catch(() => setMAch(null))
  })
  // 改动说明：登录态改订阅 auth store（同轴承详情页，access 只存内存旧写法恒判未登录）
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  // 勋章园展示序：最近点亮优先（与个人勋章卡同口径），最多 12 枚
  const medalItems = (mAch?.items ?? [])
    .filter((i) => i.unlocked)
    .sort((a, b) => (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? ''))
    .slice(0, 12)
  const [isFollowed, setIsFollowed] = useState(false)
  // 改动说明（v1.7.14）：纠错面板可见态（结构化纠错 CorrectionSheet）
  const [correctVisible, setCorrectVisible] = useState(false)
  // 改动说明（v1.0.0 评价系统）：商家评价列表与评分展示，作为选人依据
  const [reviews, setReviews] = useState<MerchantReviewItem[]>([])
  // 改动说明（v1.0.1）：被举报的评价（打开举报面板）
  const [reporting, setReporting] = useState<MerchantReviewItem | null>(null)

  useDidShow(() => {
    if (!id) return
    getMerchantDetail(id).then(setDetail).catch(() => {})
    getMerchantBearings(id).then(r => setBearings(r?.items || [])).catch(() => {})
    // 改动说明（v1.0.0 评价系统）：取最近 3 条已发布评价，失败静默不影响详情
    getMerchantReviews(id, 1, 3).then(r => setReviews(r?.items || [])).catch(() => setReviews([]))
    // 关注状态回显 + 浏览上报（仅登录时）
    if (isLoggedIn) {
      checkFollow(id).then(setIsFollowed).catch(() => setIsFollowed(false))
      recordMerchantView(id)
    } else {
      setIsFollowed(false)
    }
  })

  const requireLogin = () => {
    showConfirmDialog({ title: '提示', content: '该功能需登录后使用', confirmText: '去登录' }).then((ok) => {
      if (ok) Taro.navigateTo({ url: '/pages/auth/login' })
    })
  }
  // 关注/取消关注切换
  const handleFollow = async () => {
    if (!isLoggedIn) return requireLogin()
    const res = await toggleFollow(id, isFollowed).catch(() => null)
    if (res?.success) {
      setIsFollowed(!isFollowed)
      Taro.showToast({ title: isFollowed ? '已取消关注' : '已关注', icon: 'none' })
    } else {
      // 改动说明：服务端返回「已关注过该商家」说明本地状态过期，直接把按钮同步为已关注，
      //   避免用户反复点击；其余失败（不能关注自己的商户 / 网络异常）原样提示 API 文案
      const msg = res?.message || '操作失败，请稍后重试'
      if (!isFollowed && msg.includes('已关注')) setIsFollowed(true)
      Taro.showToast({ title: msg, icon: 'none' })
    }
  }
  // 改动说明（v1.7.14）：纠错从占位 toast 改为打开结构化纠错面板
  const handleCorrect = () => { if (!isLoggedIn) return requireLogin(); setCorrectVisible(true) }
  const goBearing = (bid: string) => Taro.navigateTo({ url: `/pages/home/bearingDetail?id=${bid}` })

  // v1.6.0 微信/抖音小程序原生分享内容（H5 由框架注入；RN 平台不支持，包装内静默跳过）：分享商家主页引流
  useShareMessage(() => ({
    title: `${detail?.name || ''} · ${detail?.isVerified ? '认证商家' : '轴承商家'}`,
    path: `/pages/merchant/merchantDetail?id=${id}`,
  }))

  /**
   * 邀请本商家报价（v1.6.0 电话单轨 / v1.8.0 邀请化）：商家主页不再直接亮号码，只给此入口；
   * 预填"邀请 + 只勾选本商家"后跳发布页（型号留空由用户填），撮合成达后双方互给电话。
   */
  const handleInquire = () => {
    if (!isLoggedIn) return requireLogin()
    void setObject('sourcing_publish_prefill', {
      partNumber: '',
      brand: '',
      bearingId: null,
      visibility: 1,
      invitedMerchantIds: [id],
    })
    Taro.navigateTo({ url: '/pages/discover/publish' })
  }

  return (
    <PageLayout nav={<NavBar title="商家主页" showBack rightSlot={
        <ShareButton
          title={`${detail?.name || ''} · ${detail?.isVerified ? '认证商家' : '轴承商家'}`}
          path={`/s/merchant/${id}`}
          label="分享"
        />
      } />}>
      <View className='md'>
        {/* 头部：Logo + 名称 + 认证 + 类型 */}
        <View className='md-hero' style={{ backgroundColor: t.bgCard }}>
          <MediaImage
            url={detail?.logoUrl}
            className='md-logo'
            mode='aspectFit'
            fallback={
              <View className='md-logo-ph' style={{ backgroundColor: t.primaryLight }}>
                <Icon name="store" size={32} color={t.primary} />
              </View>
            }
          />
          <View className='md-hero-info'>
            <View className='md-name-row'>
              <Text className='md-name' style={{ ...fs(18), color: t.textPrimary }} numberOfLines={1}>{detail?.name || '—'}</Text>
              {/* 改动说明（v1.7.62 徽章统一）：先身份（已认证/未认证）后等级，与列表行口径一致；
                  互联网来源不再叠加身份徽章，只由 MerchantBadge 出「互联网」一枚
                  （这类商家无账号、尚未入驻，库里虽是 Ordinary 但对外不称"普通"） */}
              {detail && !detail.isInternetSource ? (
                detail.isVerified ? (
                  <View style={{ marginLeft: 6, paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4, backgroundColor: t.primaryLight }}>
                    <Text style={{ ...fs(10), color: t.primary, fontWeight: 'bold' }}>已认证</Text>
                  </View>
                ) : (
                  <View style={{ marginLeft: 6, paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4, backgroundColor: t.bgInput }}>
                    <Text style={{ ...fs(10), color: t.textTertiary }}>未认证</Text>
                  </View>
                )
              ) : null}
              <MerchantBadge rank={merchantRank} isInternetSource={detail?.isInternetSource} size={11} withIcon />
            </View>
            {detail?.companyName ? <Text className='md-sub' style={{ ...fs(13), color: t.textTertiary }} numberOfLines={1}>{detail.companyName}</Text> : null}
            {/* 改动说明：type 脏数据可能是 "0"/空，过滤掉避免眉部显示无意义的 "0" */}
            {/* 改动说明（v2.13.2）：改用 typeDisplay，此前直接渲染枚举名英文（Manufacturer 等） */}
                  {detail?.typeDisplay ? <Text className='md-sub' style={{ ...fs(12), color: t.textTertiary }}>{detail.typeDisplay}</Text> : null}
          </View>
        </View>

        {/* 改动说明（v1.7.60 互联网数据展示）：互联网来源商家（无账号、未认证）属互联网公开数据，
            明确标注"未经平台核实"，避免被误认为平台认证商家 */}
        {detail?.isInternetSource && (
          <View
            style={{ margin: 12, marginTop: 0, paddingTop: 10, paddingBottom: 10, paddingLeft: 14, paddingRight: 14, borderRadius: 10, backgroundColor: t.bgInput, borderStyle: 'solid', borderWidth: 1, borderColor: t.border }}
          >
            <Text style={{ ...fs(12), color: t.textSecondary, fontWeight: '600' }}>互联网数据 · 未经平台核实</Text>
            <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 4 }}>
              该商家信息来自互联网公开信息，平台暂未与其建立联系，号码可能已变更，联系时请自行核实
            </Text>
          </View>
        )}

        {/* v2.6.0 商家勋章园（承 v2.1.0 徽章排升级）：常驻卡——头部"商家勋章园 + 共 N 枚"，
            勋章双环占位排（rare 金环/主题色环，与个人勋章卡同款），
            底部履约达成次数（历史信任信号） */}
        <View className='md-card' style={{ backgroundColor: t.bgCard }}>
          <MedalSummary
            title='商家勋章园'
            items={medalItems}
            total={mAch?.unlockedCount ?? 0}
          />
          {(detail?.completedTaskCount ?? 0) > 0 && (
            <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 8 }}>履约累计达成 {detail?.completedTaskCount} 次</Text>
          )}
        </View>

        {/* 成员横幅（v2.6.0 双界面拆分）：本页回归纯公开展示，自家成员给一条
            进入管理页的导航（建议1 落地：两界面互留导航） */}
        {detail?.isMerchantMember && (
          <View
            style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', margin: 12, marginTop: 0, paddingTop: 10, paddingBottom: 10, paddingLeft: 14, paddingRight: 14, borderRadius: 10, backgroundColor: 'rgba(139,92,246,0.10)', borderStyle: 'solid', borderWidth: 1, borderColor: 'rgba(139,92,246,0.35)' }}
            onClick={() => Taro.navigateTo({ url: '/pages/merchant/home' })}
          >
            <Icon name='shield' size={16} color='#8B5CF6' />
            <Text style={{ ...fs(13), color: '#8B5CF6', flex: 1, marginLeft: 8 }}>这是你经营的商家</Text>
            <Text style={{ ...fs(13), color: '#8B5CF6', fontWeight: '600' }}>进入管理 ›</Text>
          </View>
        )}

        {/* 联系信息 */}
        <View className='md-card' style={{ backgroundColor: t.bgCard }}>
          <Text className='md-card-title' style={{ ...fs(15), color: t.textPrimary }}>商家信息</Text>
          {detail?.contactPerson && (
            <View className='md-row'>
              <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>联系人</Text>
              <Text className='md-v' style={{ ...fs(13), color: t.textPrimary }}>{detail.contactPerson}</Text>
            </View>
          )}
          {/* v1.6.0 电话单轨：本页不再直接显示号码，只给"邀请报价"入口（号码撮合达成后互给）
              改动说明（v1.8.0 公开/邀请）：入口语义由"定向询价"改为"邀请"，预勾选本商家
              改动说明（v1.8.1）：自家商户不显示该入口——无需给自己发邀约（候选清单同样排除本商户） */}
          {detail?.isMerchantMember ? (
            <View className='md-row'>
              <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>联系方式</Text>
              <Text className='md-v' style={{ ...fs(13), color: t.textTertiary }}>你经营的商家</Text>
            </View>
          ) : detail?.isInternetSource ? (
            // 改动说明（v1.8.5 公开口径）：互联网来源商家的号码原样展示且可直接拨打，
            //   做成可点药丸（无手机/固话时回退邮箱；都没有显示"未公开"），与本页"暂不接收邀约"分支区分
            <View className='md-row'>
              <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>联系方式</Text>
              <View className='md-v' style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
                {(detail?.contact?.mobile || detail?.contact?.phone) ? (
                  <View
                    style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 8, paddingTop: 3, paddingBottom: 3, borderRadius: 12, backgroundColor: t.bgInput }}
                    onClick={() => callPhone(detail?.contact?.mobile || detail?.contact?.phone)}
                  >
                    <Icon name="phone" size={12} color={t.primary} />
                    <Text style={{ ...fs(12), color: t.primary, marginLeft: 4 }}>{detail?.contact?.mobile || detail?.contact?.phone}</Text>
                  </View>
                ) : (
                  <Text style={{ ...fs(13), color: t.textPrimary }}>{detail?.contact?.email || '未公开'}</Text>
                )}
              </View>
            </View>
          ) : detail?.isVerified && (detail?.status ?? 'Active') === 'Active' ? (
            <View className='md-row' onClick={handleInquire}>
              <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>联系方式</Text>
              <View className='md-v-call'>
                <Text className='md-v' style={{ ...fs(13), color: t.primaryText }}>
                  {isLoggedIn ? '邀请报价后互给' : '登录后邀请报价'}
                </Text>
                <Icon name="search" size={16} color={t.primaryText} />
              </View>
            </View>
          ) : (
            // 改动说明（v1.7.54 邀请候选口径）：未认证或非生效商家的邀请必被服务端拒绝，改为只读提示
            <View className='md-row'>
              <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>联系方式</Text>
              <Text className='md-v' style={{ ...fs(13), color: t.textTertiary }}>该商家暂不接收邀约</Text>
            </View>
          )}
          {/* 改动说明（v1.8.5）：防骚扰提示只对平台认证商家成立；互联网数据已按公开口径原样展示 */}
          {!detail?.isInternetSource && (
            <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 2 }}>为防骚扰，联系电话在寻货撮合达成后由双方互给</Text>
          )}
          {detail?.address && (
            <View className='md-row'>
              <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>地址</Text>
              <Text className='md-v' style={{ ...fs(13), color: t.textPrimary }}>{detail.address}</Text>
            </View>
          )}
          <View className='md-row'>
            <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>在售 / 粉丝</Text>
            <Text className='md-v' style={{ ...fs(13), color: t.textPrimary }}>{detail?.productCount ?? 0} / {detail?.followerCount ?? 0}</Text>
          </View>
          {/* 改动说明（v1.0.0 评价系统）：评价摘要，不足最少样本数时只显示条数；v1.0.1 总开关关闭时整体隐藏 */}
          {(detail?.ratingCount ?? 0) > 0 && isReviewEnabled() && (
            <View className='md-row'>
              <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>评价</Text>
              <Text className='md-v' style={{ ...fs(13), color: t.textPrimary }}>
                {detail?.ratingAverage ? `★ ${detail.ratingAverage.toFixed(1)} · ${detail.ratingCount} 条` : `${detail?.ratingCount ?? 0} 条`}
              </Text>
            </View>
          )}
        </View>

        {/* 改动说明（v1.0.1 评价系统）：登录用户在本店有待评价的成交时，给出一条直达入口 */}
        {(detail?.pendingReviewCount ?? 0) > 0 && isReviewEnabled() ? (
          <View
            className='md-card'
            style={{ backgroundColor: t.bgCard, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
            onClick={() => Taro.navigateTo({ url: `/pages/my/reviews?tab=pending&merchantId=${id}` })}
          >
            <Text style={{ ...fs(13), color: t.textPrimary }}>你有 {detail?.pendingReviewCount} 笔成交待评价</Text>
            <Text style={{ ...fs(13), color: t.primary }}>去评价</Text>
          </View>
        ) : null}

        {/* 改动说明（v1.0.0 评价系统）：最近评价摘要（最多 3 条，不足最少样本数时平均分不展示） */}
        {reviews.length > 0 && isReviewEnabled() && (
          <View className='md-card' style={{ backgroundColor: t.bgCard }}>
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text className='md-card-title' style={{ ...fs(15), color: t.textPrimary }}>最新评价</Text>
              <Text
                style={{ ...fs(12), color: t.primary }}
                onClick={() => Taro.navigateTo({ url: `/pages/merchant/reviews?id=${id}&name=${encodeURIComponent(detail?.name || '')}` })}
              >
                查看全部
              </Text>
            </View>
            {reviews.map((r) => (
              <View key={r.id} className='md-row' style={{ alignItems: 'flex-start' }}>
                <Text className='md-k' style={{ ...fs(13), color: t.textTertiary }}>{r.reviewerDisplayName}</Text>
                <View className='md-v' style={{ flex: 1 }}>
                  <Text style={{ ...fs(13), color: t.textPrimary }}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</Text>
                  {r.content ? <Text style={{ ...fs(13), color: t.textSecondary, marginTop: 2 }}>{r.content}</Text> : null}
                  {r.merchantReply ? (
                    <View style={{ marginTop: 4, paddingLeft: 8, paddingRight: 8, paddingTop: 6, paddingBottom: 6, borderRadius: 6, backgroundColor: t.bgPage }}>
                      <Text style={{ ...fs(11), color: t.textTertiary }}>商家回复：{r.merchantReply}</Text>
                    </View>
                  ) : null}
                  {r.tags?.length ? <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 2 }}>{r.tags.join(' · ')}</Text> : null}
                  {isLoggedIn ? (
                    <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 4 }} onClick={() => setReporting(r)}>举报</Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* 在售轴承 */}
        <View className='md-card' style={{ backgroundColor: t.bgCard }}>
          <Text className='md-card-title' style={{ ...fs(15), color: t.textPrimary }}>在售轴承（{bearings.length}）</Text>
          {bearings.length === 0 && <Text className='md-empty' style={{ ...fs(13), color: t.textTertiary }}>暂无在售轴承</Text>}
          {bearings.map((b) => (
            <View key={b.bearingId} className='md-list-row' onClick={() => goBearing(b.bearingId)}>
              {/* v1.7.56 店铺商品优先展示商家实拍图（认货），无商家图时留出行文字布局 */}
              {b.coverImageUrl ? (
                <MediaImage
                  url={b.coverImageUrl}
                  mode='aspectFill'
                  style={{ width: 44, height: 44, borderRadius: 8, marginRight: 10 }}
                />
              ) : null}
              <View className='md-list-main'>
                <Text className='md-list-name' style={{ ...fs(15), color: t.textPrimary }}>{b.bearingPartNumber}</Text>
                <Text className='md-list-sub' style={{ ...fs(12), color: t.textTertiary }}>
                  {b.bearingTypeName}{b.brandName ? ` · ${b.brandName}` : ''}
                </Text>
              </View>
              {/* 改动说明（v1.7.50）：纯数字报价补人民币符号，避免裸数字被误读为库存/数量 */}
              {b.priceDescription ? <Text className='md-list-price' style={{ ...fs(14), color: t.primaryText }}>{formatPriceText(b.priceDescription)}</Text> : null}
              <Icon name="chevron_right" size={18} color={t.textTertiary} />
            </View>
          ))}
        </View>

        {/* 操作：关注 / 纠错（登录门槛） */}
        {/* 改动说明（禁止自关注）：自家店铺把关注按钮换成「本店 · 管理店铺」，
            关注自家店铺无业务意义，会污染粉丝数与「我关注的商家」，服务端同样拒绝 */}
        <View className='md-actions'>
          {detail?.isMerchantMember ? (
            <View className='md-btn' style={{ backgroundColor: t.primary }} onClick={() => void openMerchant(id, 'workbench')}>
              <Icon name='store' size={18} color={t.textOnPrimary} />
              <Text className='md-btn-text' style={{ ...fs(15), color: t.textOnPrimary }}>本店 · 管理店铺</Text>
            </View>
          ) : (
            <View className='md-btn' style={{ backgroundColor: isFollowed ? t.danger : t.primary }} onClick={handleFollow}>
              <Icon name={isFollowed ? 'user-check' : 'user-plus'} size={18} color={t.textOnPrimary} />
              <Text className='md-btn-text' style={{ ...fs(15), color: t.textOnPrimary }}>{isFollowed ? '已关注' : '关注'}</Text>
            </View>
          )}
          <View className='md-btn-ghost' style={{ borderColor: t.border }} onClick={handleCorrect}>
            <Icon name="edit" size={18} color={t.textSecondary} />
            <Text className='md-btn-ghost-text' style={{ ...fs(15), color: t.textSecondary }}>纠错</Text>
          </View>
        </View>
      </View>
      <CorrectionSheet visible={correctVisible} targetType='Merchant' targetId={id} onClose={() => setCorrectVisible(false)} />
      <ReportSheet
        visible={!!reporting}
        onClose={() => setReporting(null)}
        onSubmit={async (reasonType, reason) => {
          if (!reporting) return
          await reportReview(reporting.id, reasonType, reason)
          setReporting(null)
          showTip('举报已提交，我们会尽快核查')
        }}
      />
    </PageLayout>
  )
}