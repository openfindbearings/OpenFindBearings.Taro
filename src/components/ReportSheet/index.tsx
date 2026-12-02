// 举报面板（v1.0.1）：原因单选 + 补充说明（≤200 字），三端复用 OverlaySheet。
import { useState } from 'react'
import { View, Text, Textarea } from '@tarojs/components'
import OverlaySheet from '../OverlaySheet'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { showTip } from '../../utils/toast'

/** 举报原因（与 API ReviewReportReasonType 一致） */
export const REPORT_REASONS: Array<{ value: number; label: string }> = [
  { value: 1, label: '虚假评价' },
  { value: 2, label: '辱骂攻击' },
  { value: 3, label: '广告引流' },
  { value: 4, label: '侵权' },
  { value: 5, label: '其他' }
]

export interface ReportSheetProps {
  /** 是否可见 */
  visible: boolean
  /** 关闭回调 */
  onClose: () => void
  /** 提交举报（reasonType 1~5、reason 可空）；抛错时面板保持打开并提示 */
  onSubmit: (reasonType: number, reason: string) => Promise<void>
}

/** 举报评价面板：选原因 + 填说明 + 提交 */
export default function ReportSheet({ visible, onClose, onSubmit }: ReportSheetProps) {
  const t = useTheme()
  const fs = useFs()
  const [reasonType, setReasonType] = useState(1)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const reset = () => {
    setReasonType(1)
    setReason('')
  }

  const handleClose = () => {
    reset()
    onClose()
  }

  const handleSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      await onSubmit(reasonType, reason.trim())
      reset()
    } catch (e: any) {
      showTip(e?.message || '举报提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <OverlaySheet visible={visible} onClose={handleClose}>
      <View style={{ paddingBottom: 8 }}>
        <Text style={{ ...fs(16), fontWeight: 'bold', color: t.textPrimary }}>举报评价</Text>

        <View style={{ marginTop: 12 }}>
          {REPORT_REASONS.map((item) => {
            const active = reasonType === item.value
            return (
              <View
                key={item.value}
                onClick={() => setReasonType(item.value)}
                style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingTop: 8, paddingBottom: 8 }}
              >
                <View
                  style={{
                    width: 18, height: 18, borderRadius: 9, borderWidth: 1,
                    borderColor: active ? t.primary : t.border,
                    backgroundColor: active ? t.primary : 'transparent',
                    alignItems: 'center', justifyContent: 'center', marginRight: 8
                  }}
                >
                  {active ? <Text style={{ ...fs(11), color: '#FFFFFF' }}>✓</Text> : null}
                </View>
                <Text style={{ ...fs(14), color: t.textPrimary }}>{item.label}</Text>
              </View>
            )
          })}
        </View>

        <Textarea
          value={reason}
          onInput={(e) => setReason((e.detail as any).value || '')}
          maxlength={200}
          placeholder='补充说明（选填，最多 200 字）'
          style={{
            width: '100%', height: 80, marginTop: 8, padding: 10, borderRadius: 8,
            backgroundColor: t.bgPage, color: t.textPrimary, ...fs(14)
          }}
        />

        <View style={{ display: 'flex', flexDirection: 'row', marginTop: 16 }}>
          <View
            onClick={handleClose}
            style={{ flex: 1, height: 40, borderRadius: 20, backgroundColor: t.bgPage, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}
          >
            <Text style={{ ...fs(14), color: t.textSecondary }}>取消</Text>
          </View>
          <View
            onClick={handleSubmit}
            style={{ flex: 2, height: 40, borderRadius: 20, backgroundColor: submitting ? t.textTertiary : '#EF4444', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ ...fs(14), color: '#FFFFFF' }}>{submitting ? '提交中…' : '提交举报'}</Text>
          </View>
        </View>
      </View>
    </OverlaySheet>
  )
}