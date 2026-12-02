// 商家全部评价页（v1.0.1 评价系统）：分页浏览已发布评价，并提供举报入口。
// 改动说明：商家详情只展示最近 3 条，此前没有"查看全部"，也没有任何举报入口，内容安全的第三层防线形同虚设。
import { useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import { useDidShow, useRouter } from '@tarojs/taro'
import NavBar from '../../components/NavBar'
import PageLayout from '../../platforms/PageLayout'
import ReportSheet from '../../components/ReportSheet'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { useAuthStore } from '../../stores/auth'
import { getMerchantReviews, reportReview, type MerchantReviewItem } from '../../services/merchant'
import { formatDate } from '../../utils/format'
import { showTip } from '../../utils/toast'

definePageConfig({ disableScroll: true })

const PAGE_SIZE = 20

/** 商家全部评价页 */
export default function MerchantReviewsPage() {
  const t = useTheme()
  const fs = useFs()
  const router = useRouter()
  const id = (router.params as any)?.id as string | undefined
  const merchantName = (router.params as any)?.name ? decodeURIComponent((router.params as any).name) : ''
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)

  const [items, setItems] = useState<MerchantReviewItem[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [reporting, setReporting] = useState<MerchantReviewItem | null>(null)

  const load = (targetPage: number, append: boolean) => {
    if (!id || loading) return
    setLoading(true)
    getMerchantReviews(id, targetPage, PAGE_SIZE)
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

  return (
    <PageLayout nav={<NavBar title={merchantName ? `${merchantName}的评价` : '全部评价'} showBack />}>
      <ScrollView scrollY style={{ flex: 1 }} onScrollToLower={handleLoadMore}>
        <View style={{ padding: 12 }}>
          {items.length === 0 && !loading ? (
            <Text style={{ ...fs(13), color: t.textTertiary }}>暂无已发布的评价。</Text>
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

              {/* 举报入口：仅登录用户可见，不能举报自己的（服务端校验） */}
              {isLoggedIn ? (
                <View
                  onClick={() => setReporting(r)}
                  style={{ alignSelf: 'flex-end', marginTop: 8, paddingLeft: 10, paddingRight: 10, height: 26, borderRadius: 13, backgroundColor: t.bgPage, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ ...fs(11), color: t.textTertiary }}>举报</Text>
                </View>
              ) : null}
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