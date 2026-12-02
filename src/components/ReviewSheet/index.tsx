// 评价面板（v1.0.1）：星级 + 固定标签 + 正文 + 匿名开关。
// 三端复用 OverlaySheet（H5/小程序 fixed 浮层，RN 自绘遮罩），不引入新依赖。
import { useEffect, useState } from 'react'
import { View, Text, Textarea } from '@tarojs/components'
import OverlaySheet from '../OverlaySheet'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { showTip } from '../../utils/toast'

/** 正面标签（与 API ReviewTags.Positive 一致） */
const POSITIVE_TAGS = ['货真价实', '响应及时', '沟通顺畅', '包装规范', '发货快', '价格实在']
/** 负面标签（与 API ReviewTags.Negative 一致） */
const NEGATIVE_TAGS = ['货不对板', '应答慢', '沟通不畅', '包装差', '延迟发货']

export interface ReviewSheetProps {
  /** 是否可见 */
  visible: boolean
  /** 关闭回调 */
  onClose: () => void
  /** 提交回调（rating 1~5、tags、content、isAnonymous）；抛错时面板保持打开并提示 */
  onSubmit: (rating: number, tags: string[], content: string, isAnonymous: boolean) => Promise<void>
  /** 标题（默认"评价商家"） */
  title?: string
  /** 是否允许匿名（跟随站点配置，关闭时隐藏开关并按实名提交） */
  allowAnonymous?: boolean
  /** 正文上限（跟随 Review.MaxContentLength，默认 500） */
  maxLength?: number
}

/**
 * 评价面板：点星选分、点标签多选（最多 5 个）、写正文、匿名开关。
 * 提交期间禁用按钮；失败由面板统一提示（不关闭、不清空，便于修改重试）。
 */
export default function ReviewSheet({
  visible,
  onClose,
  onSubmit,
  title = '评价商家',
  allowAnonymous = true,
  maxLength = 500
}: ReviewSheetProps) {
  const t = useTheme()
  const fs = useFs()
  const [rating, setRating] = useState(5)
  const [tags, setTags] = useState<string[]>([])
  const [content, setContent] = useState('')
  const [anonymous, setAnonymous] = useState(allowAnonymous)
  const [submitting, setSubmitting] = useState(false)

  // 改动说明（v1.0.1）：站点关闭匿名时强制实名；配置变化时同步初始值
  useEffect(() => {
    if (!allowAnonymous) setAnonymous(false)
  }, [allowAnonymous])

  const toggleTag = (tag: string) => {
    setTags((prev) => {
      if (prev.includes(tag)) return prev.filter((x) => x !== tag)
      if (prev.length >= 5) return prev
      return [...prev, tag]
    })
  }

  const reset = () => {
    setRating(5)
    setTags([])
    setContent('')
    setAnonymous(allowAnonymous)
  }

  // 改动说明（v1.0.1）：取消/关闭时清空草稿，下一次打开不再带上次输入
  const handleClose = () => {
    reset()
    onClose()
  }

  const handleSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      await onSubmit(rating, tags, content.trim(), allowAnonymous ? anonymous : false)
      reset()
    } catch (e: any) {
      // 改动说明（v1.0.1）：原实现未捕获异常，提交失败时用户看到的是"点了没反应"
      showTip(e?.message || '提交失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OverlaySheet visible={visible} onClose={handleClose}>
      <View style={{ paddingBottom: 8 }}>
        <Text style={{ ...fs(16), fontWeight: 'bold', color: t.textPrimary }}>{title}</Text>

        {/* 星级 */}
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Text
              key={n}
              onClick={() => setRating(n)}
              style={{ ...fs(26), marginRight: 6, color: n <= rating ? '#F59E0B' : t.textTertiary }}
            >
              {n <= rating ? '★' : '☆'}
            </Text>
          ))}
          <Text style={{ ...fs(13), color: t.textSecondary, marginLeft: 6 }}>{rating} 分</Text>
        </View>

        {/* 标签 */}
        <Text style={{ ...fs(13), color: t.textSecondary, marginTop: 14 }}>{'印象（最多选 5 个）'}</Text>
        <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
          {[...POSITIVE_TAGS, ...NEGATIVE_TAGS].map((tag) => {
            const active = tags.includes(tag)
            return (
              <Text
                key={tag}
                onClick={() => toggleTag(tag)}
                style={{
                  ...fs(13),
                  paddingLeft: 10, paddingRight: 10, paddingTop: 5, paddingBottom: 5,
                  marginRight: 8, marginBottom: 8, borderRadius: 14,
                  color: active ? t.primary : t.textSecondary,
                  backgroundColor: active ? t.primaryLight : t.bgPage,
                }}
              >
                {tag}
              </Text>
            )
          })}
        </View>

        {/* 正文 */}
        <Textarea
          value={content}
          onInput={(e) => setContent((e.detail as any).value || '')}
          maxlength={maxLength}
          placeholder='说说这次交易体验（请勿填写联系方式，平台会自动隐藏）'
          style={{
            width: '100%', height: 88, marginTop: 6, padding: 10, borderRadius: 8,
            backgroundColor: t.bgPage, color: t.textPrimary, ...fs(14),
          }}
        />

        {/* 匿名开关（站点关闭匿名时不渲染，避免"以为匿名实际实名"） */}
        {allowAnonymous ? (
          <View
            onClick={() => setAnonymous((v) => !v)}
            style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 10 }}
          >
            <View
              style={{
                width: 18, height: 18, borderRadius: 9, borderWidth: 1,
                borderColor: anonymous ? t.primary : t.border,
                backgroundColor: anonymous ? t.primary : 'transparent',
                alignItems: 'center', justifyContent: 'center', marginRight: 6,
              }}
            >
              {anonymous ? <Text style={{ ...fs(11), color: '#FFFFFF' }}>✓</Text> : null}
            </View>
            <Text style={{ ...fs(13), color: t.textSecondary }}>匿名评价</Text>
          </View>
        ) : null}

        {/* 操作 */}
        <View style={{ display: 'flex', flexDirection: 'row', marginTop: 16 }}>
          <View
            onClick={handleClose}
            style={{ flex: 1, height: 40, borderRadius: 20, backgroundColor: t.bgPage, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}
          >
            <Text style={{ ...fs(14), color: t.textSecondary }}>取消</Text>
          </View>
          <View
            onClick={handleSubmit}
            style={{ flex: 2, height: 40, borderRadius: 20, backgroundColor: submitting ? t.textTertiary : t.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ ...fs(14), color: '#FFFFFF' }}>{submitting ? '提交中…' : '提交评价'}</Text>
          </View>
        </View>
      </View>
    </OverlaySheet>
  )
}