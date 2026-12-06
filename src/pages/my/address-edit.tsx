// 收货地址新增/编辑（v3.3.0）：姓名、电话、省市区、详细地址、默认开关，支持粘贴文本智能识别。
// 省市区用文本输入而非 Picker region：Taro RN 不支持小程序的选择器，文本输入三端一致。
// 识别结果只填表单，用户确认后保存。
import { useState, useEffect } from 'react'
import { View, Text, Input } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import Icon from '../../components/Icon'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import { createAddress, listAddresses, updateAddress } from '../../services/address'
import { parseAddressText } from '../../utils/addressParse'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 统一提供
definePageConfig({ disableScroll: true })

/** 输入框统一样式生成 */
function inputStyle(t: any, fs: any) {
  return { ...fs(14), color: t.textPrimary, backgroundColor: t.bgInput, borderRadius: 10, paddingLeft: 12, paddingRight: 12, paddingTop: 9, paddingBottom: 9, marginTop: 8 }
}

/** 收货地址编辑页 */
export default function AddressEditPage() {
  const t = useTheme()
  const fs = useFs()
  const router = useRouter()
  const editId = router.params.id || ''

  const [receiverName, setReceiverName] = useState('')
  const [phone, setPhone] = useState('')
  const [province, setProvince] = useState('')
  const [city, setCity] = useState('')
  const [district, setDistrict] = useState('')
  const [detail, setDetail] = useState('')
  const [isDefault, setIsDefault] = useState(false)

  // 粘贴识别原文与展开态
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')

  const [busy, setBusy] = useState(false)

  // 编辑态：从列表接口取当前地址回填（无单条 GET，列表量小）
  useEffect(() => {
    if (!editId) return
    void listAddresses().then((list) => {
      const a = (list || []).find((x) => x.id === editId)
      if (!a) return
      setReceiverName(a.receiverName)
      setPhone(a.phone)
      setProvince(a.province || '')
      setCity(a.city || '')
      setDistrict(a.district || '')
      setDetail(a.detail)
      setIsDefault(a.isDefault)
    })
  }, [editId])

  /** 智能识别粘贴文本：只填表单，不保存 */
  const doParse = () => {
    if (!pasteText.trim()) {
      Taro.showToast({ title: '先粘贴一段地址文本', icon: 'none' })
      return
    }
    const p = parseAddressText(pasteText)
    if (p.receiverName) setReceiverName(p.receiverName)
    if (p.phone) setPhone(p.phone)
    if (p.province) setProvince(p.province)
    if (p.city) setCity(p.city)
    if (p.district) setDistrict(p.district)
    if (p.detail) setDetail(p.detail)
    Taro.showToast({ title: '已识别，请核对', icon: 'success' })
    setPasteOpen(false)
  }

  /** 保存：姓名、电话、详细地址必填 */
  const doSave = async () => {
    if (!receiverName.trim()) { Taro.showToast({ title: '请填写收货人', icon: 'none' }); return }
    if (!phone.trim()) { Taro.showToast({ title: '请填写手机号', icon: 'none' }); return }
    if (!detail.trim()) { Taro.showToast({ title: '请填写详细地址', icon: 'none' }); return }

    const body = {
      receiverName: receiverName.trim(),
      phone: phone.trim(),
      province: province.trim() || null,
      city: city.trim() || null,
      district: district.trim() || null,
      detail: detail.trim(),
      isDefault
    }

    setBusy(true)
    try {
      if (editId) await updateAddress(editId, body)
      else await createAddress(body)
      Taro.showToast({ title: '已保存', icon: 'success' })
      setTimeout(() => Taro.navigateBack(), 500)
    } catch (e: any) {
      Taro.showToast({ title: e?.message || '保存失败', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageLayout nav={<NavBar title={editId ? '编辑地址' : '新增地址'} showBack />}>
      <View style={{ marginLeft: 12, marginRight: 12, marginTop: 12 }}>
        {/* 粘贴识别 */}
        <View
          onClick={() => setPasteOpen(!pasteOpen)}
          style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 14, paddingTop: 11, paddingBottom: 11, borderRadius: 10, backgroundColor: t.primaryLight }}
        >
          <Icon name='clipboard' size={16} color={t.primary} />
          <Text style={{ ...fs(13), color: t.primary, marginLeft: 6, flex: 1 }}>粘贴地址文本，一键识别</Text>
          <Icon name={pasteOpen ? 'chevron-up' : 'chevron-down'} size={15} color={t.primary} />
        </View>

        {pasteOpen && (
          <View style={{ marginTop: 8 }}>
            <Input
              style={{ ...fs(13), color: t.textPrimary, backgroundColor: t.bgInput, borderRadius: 10, paddingLeft: 12, paddingRight: 12, paddingTop: 9, paddingBottom: 9 }}
              placeholder='示例：张三 13800138000 河南省洛阳市涧西区中州西路15号'
              placeholderTextColor={t.textTertiary}
              value={pasteText}
              onInput={(e: any) => setPasteText(e.detail.value)}
            />
            <View style={{ display: 'flex', flexDirection: 'row', marginTop: 8 }}>
              <View style={{ flex: 1, marginRight: 8, paddingTop: 9, paddingBottom: 9, borderRadius: 18, backgroundColor: t.bgInput, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => { setPasteOpen(false); setPasteText('') }}>
                <Text style={{ ...fs(13), color: t.textSecondary }}>取消</Text>
              </View>
              <View style={{ flex: 1, paddingTop: 9, paddingBottom: 9, borderRadius: 18, backgroundColor: t.primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={doParse}>
                <Text style={{ ...fs(13), color: '#FFFFFF' }}>识别并填入</Text>
              </View>
            </View>
          </View>
        )}

        {/* 表单 */}
        <View style={{ marginTop: 12, backgroundColor: t.bgCard, borderRadius: 12, paddingLeft: 14, paddingRight: 14, paddingTop: 6, paddingBottom: 14 }}>
          <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 8 }}>收货人</Text>
          <Input style={inputStyle(t, fs)} placeholder='姓名' placeholderTextColor={t.textTertiary} value={receiverName} onInput={(e: any) => setReceiverName(e.detail.value)} />

          <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 12 }}>手机号</Text>
          <Input style={inputStyle(t, fs)} type='number' placeholder='手机号' placeholderTextColor={t.textTertiary} value={phone} onInput={(e: any) => setPhone(e.detail.value)} />

          <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 12 }}>地区（可只填详细地址）</Text>
          <View style={{ display: 'flex', flexDirection: 'row' }}>
            <Input style={{ ...inputStyle(t, fs), flex: 1, marginRight: 6 }} placeholder='省' placeholderTextColor={t.textTertiary} value={province} onInput={(e: any) => setProvince(e.detail.value)} />
            <Input style={{ ...inputStyle(t, fs), flex: 1, marginRight: 6 }} placeholder='市' placeholderTextColor={t.textTertiary} value={city} onInput={(e: any) => setCity(e.detail.value)} />
            <Input style={{ ...inputStyle(t, fs), flex: 1 }} placeholder='区/县' placeholderTextColor={t.textTertiary} value={district} onInput={(e: any) => setDistrict(e.detail.value)} />
          </View>

          <Text style={{ ...fs(12), color: t.textTertiary, marginTop: 12 }}>详细地址</Text>
          <Input style={inputStyle(t, fs)} placeholder='街道、门牌号' placeholderTextColor={t.textTertiary} value={detail} onInput={(e: any) => setDetail(e.detail.value)} />

          {/* 设为默认（自绘开关，避免 RN 不支持 Switch） */}
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
            <Text style={{ ...fs(13), color: t.textPrimary, flex: 1 }}>设为默认地址</Text>
            <View
              onClick={() => setIsDefault(!isDefault)}
              style={{ width: 44, height: 26, borderRadius: 13, padding: 2, backgroundColor: isDefault ? t.primary : t.bgInput, display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: isDefault ? 'flex-end' : 'flex-start' }}
            >
              <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF' }} />
            </View>
          </View>
        </View>

        <View style={{ marginTop: 16 }}>
          <View
            onClick={() => void doSave()}
            style={{ paddingTop: 13, paddingBottom: 13, borderRadius: 22, backgroundColor: t.primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ ...fs(15, true), color: '#FFFFFF' }}>{busy ? '保存中…' : '保存'}</Text>
          </View>
        </View>

        <View style={{ height: 40 }} />
      </View>
    </PageLayout>
  )
}