// 商家评价页（v1.0.1 评价系统；v1.0.0 评价回复扩展）：
// 两种用法——商家详情进入（?id=xxx）浏览全部评价并可举报；商家工作台进入（?mine=1）管理本商户评价并可回复。
// 回复公开显示在评价下方，可覆盖修改；仅该商户在职成员可回复（服务端校验 X-Merchant-Id 与成员身份）。
import { useState } from 'react'
import { View, Text, Textarea, ScrollView } from '@tarojs/components'
import { useDidShow, useRouter } from '@tarojs/taro'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import ReportSheet from '../../components/ReportSheet'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { useMerchantStore } from '../../stores/merchant'
import { getMerchantReviews, reportReview, replyReview, type MerchantReviewItem } from '../../services/merchant'
import { formatDate } from '../../utils/format'
import { showTip } from '../../utils/toast'

definePageConfig({ disableScroll: true })

const PAGE_SIZE = 20

/** 商家评价页（浏览与举报 / 商家回复） */
export default function MerchantReviewsPage() {
  const t = useTheme()
  const fs = useFs()
  const router = useRouter()
  const routeId = (router.params as any)?.id as string | undefined
  const mine = (router.params as any)?.mine === '1'
  const merchantName = (router.params as any)?.name ? decodeURIComponent((router.params as any).name) : ''
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  // 商家工作台模式用当前商户上下文，浏览模式用路由参数商家
  const currentMerchantId = useMerchantStore((s) => s.currentMerchantId)
  const merchantId = mine ? currentMerchantId || undefined : routeId

  const [items, setItems] = useState<MerchantReviewItem[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [reporting, setReporting] = useState<MerchantReviewItem | null>(null)
  // 回复弹层：选中评价 + 草稿正文 + 提交中
  const [replying, setReplying] = useState<MerchantReviewItem | null>(null)
  const [replyText, setReplyText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  /** 高频标签（基于已加载评价聚合，取前 5；分页加载后随列表更新） */
  const topTags = (() => {
    const counts = new Map<string, number>()
    items.forEach((r) => (r.tags || []).forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)))
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  })()

  /** 拉取评价（reset=true 重载首页，false 续页追加） */
  const load = (targetPage: number, append: boolean) => {
    if (!merchantId || loading) return
    setLoading(true)
    getMerchantReviews(merchantId, targetPage, PAGE_SIZE)
      .then((r) => {
        setTotal(r?.total || 0)
        setItems((prev) => (append ? [...prev, ...(r?.items || [])] : r?.items || []))
        setPage(targetPage)
      })
      .catch(() => {
        if (!append) setItems([])
      })
      .finally(() => setLoading(false))
  }

  useDidShow(() => load(1, false))

  const handleLoadMore = () => {
    if (items.length >= total || loading) return
    load(page + 1, true)
  }

  /** 打开回复弹层：已有回复时预填，便于修改 */
  const openReply = (r: MerchantReviewItem) => {
    setReplying(r)
    setReplyText(r.merchantReply || '')
  }

  /** 提交回复：成功后更新本地条目，不整页刷新 */
  const submitReply = async () => {
    if (!replying || submitting) return
    const content = replyText.trim()
    if (!content) { showTip('请填写回复内容'); return }
    if (content.length > 200) { showTip('回复最多 200 字'); return }
    setSubmitting(true)
    try {
      const r = await replyReview(replying.id, content)
      setItems((prev) => prev.map((x) => x.id === replying.id
        ? { ...x, merchantReply: r?.merchantReply ?? content, merchantRepliedAt: r?.merchantRepliedAt ?? null }
        : x))
      setReplying(null)
      setReplyText('')
      showTip('回复已发布')
    } catch (e: any) {
      showTip(e?.message || '回复失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  const title = mine ? '我的评价' : merchantName ? `${merchantName}的评价` : '全部评价'

  return (
    <PageLayout
      nav={<NavBar title={title} showBack />}
      overlay={replying ? (
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: t.bgCard, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingLeft: 16, paddingRight: 16, paddingTop: 14, paddingBottom: 18 }}>
            <Text style={{ ...fs(15, true), color: t.textPrimary }}>回复评价</Text>
            <Text style={{ ...fs(11), color: t.textTertiary, marginTop: 4 }}>回复会公开显示在评价下方，可修改覆盖</Text>
            <Textarea
              value={replyText}
              maxlength={200}
              placeholder='介绍情况、说明处理方式或表达感谢'
              onInput={(e) => setReplyText(e.detail.value)}
              style={{ width: '100%', height: 96, marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: t.bgInput, color: t.textPrimary, fontSize: 14 }}
            />
            <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <Text style={{ ...fs(11), color: t.textTertiary }}>{replyText.length}/200</Text>
              <View style={{ display: 'flex', flexDirection: 'row' }}>
                <View
                  onClick={() => { setReplying(null); setReplyText('') }}
                  style={{ paddingLeft: 16, paddingRight: 16, height: 34, borderRadius: 17, backgroundColor: t.bgInput, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ ...fs(13), color: t.textSecondary }}>取消</Text>
                </View>
                <View
                  onClick={() => void submitReply()}
                  style={{ marginLeft: 10, paddingLeft: 16, paddingRight: 16, height: 34, borderRadius: 17, backgroundColor: submitting ? t.border : t.primary, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ ...fs(13), color: '#FFFFFF' }}>{submitting ? '提交中…' : '发布回复'}</Text>
                </View>
              </View>
            </View>
          </View>
        </View>
      ) : undefined}
    >
      <ScrollView scrollY style={{ flex: 1 }} onScrollToLower={handleLoadMore}>
        <View style={{ padding: 12 }}>
          {/* 高频标签：基于已加载评价聚合，帮助快速了解口碑关键词 */}
          {topTags.length > 0 ? (
            <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
              {topTags.map(([tag, count]) => (
                <View key={tag} style={{ marginRight: 8, marginBottom: 6, paddingLeft: 10, paddingRight: 10, paddingTop: 4, paddingBottom: 4, borderRadius: 12, backgroundColor: t.primaryLight }}>
                  <Text style={{ ...fs(11), color: t.primary }}>{tag} {count}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {items.length === 0 && !loading ? (
            <Text style={{ ...fs(13), color: t.textTertiary }}>{mine ? '还没有收到评价。' : '暂无已发布的评价。'}</Text>
          ) : null}

          {items.map((r) => (
            <View key={r.id} style={{ backgroundColor: t.bgCard, borderRadius: 12, padding: 12, marginBottom: 10 }}>
              <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ ...fs(13), color: t.textTertiary }}>{r.reviewerDisplayName || '匿名用户'}</Text>
                <Text style={{ ...fs(11), color: t.textTertiary }}>{formatDate(r.publishedAt || r.createdAt)}</Text>
              </View>
              <Text style={{ ...fs(14), color: '#F59E0B', marginTop: 4 }}>
                {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}
              </Text>
              {r.content ? (
                <Text style={{ ...fs(13), color: t.textSecondary, marginTop: 6 }}>{r.content}</Text>
              ) : null}
              {r.tags?.length ? (
                <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 4 }}>{r.tags.join(' · ')}</Text>
              ) : null}

              {/* 商家回复展示（两种模式都可见） */}
              {r.merchantReply ? (
                <View style={{ marginTop: 8, paddingLeft: 10, paddingRight: 10, paddingTop: 8, paddingBottom: 8, borderRadius: 8, backgroundColor: t.bgPage }}>
                  <Text style={{ ...fs(12, true), color: t.textSecondary }}>商家回复</Text>
                  <Text style={{ ...fs(12), color: t.textSecondary, marginTop: 4 }}>{r.merchantReply}</Text>
                </View>
              ) : null}

              <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                {/* 商家工作台：回复 / 修改回复 */}
                {mine ? (
                  <View
                    onClick={() => openReply(r)}
                    style={{ paddingLeft: 12, paddingRight: 12, height: 26, borderRadius: 13, backgroundColor: r.merchantReply ? t.bgPage : t.primaryLight, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Text style={{ ...fs(11), color: r.merchantReply ? t.textSecondary : t.primary }}>{r.merchantReply ? '修改回复' : '回复'}</Text>
                  </View>
                ) : isLoggedIn ? (
                  <View
                    onClick={() => setReporting(r)}
                    style={{ paddingLeft: 10, paddingRight: 10, height: 26, borderRadius: 13, backgroundColor: t.bgPage, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Text style={{ ...fs(11), color: t.textTertiary }}>举报</Text>
                  </View>
                ) : null}
              </View>
            </View>
          ))}

          {items.length > 0 && items.length < total ? (
            <View
              onClick={handleLoadMore}
              style={{ marginTop: 4, height: 34, borderRadius: 17, backgroundColor: t.bgCard, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ ...fs(12), color: t.textSecondary }}>{loading ? '加载中…' : '加载更多'}</Text>
            </View>
          ) : null}
          {items.length > 0 && items.length >= total ? (
            <Text style={{ ...fs(12), color: t.textTertiary, textAlign: 'center', marginTop: 4 }}>没有更多了</Text>
          ) : null}
        </View>
      </ScrollView>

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