// 全部功能页：列出所有功能入口（收藏/关注/历史/消息/设置）
// v1.7.0 度量重构：接入 PageLayout（删 rnHeight/自管 ScrollView hack）
// 从我的页"全部功能"按钮进入，功能比四宫格更全（含消息中心、设置）
// v1.9.0 快捷卡片自定义：右上角「编辑」进入选择态，勾选并保存到服务端（最多 7 个）
import { useState } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import Icon from '../../components/Icon'
import { useFs } from '../../hooks/useFontScale'
import { useTheme } from '../../hooks/useTheme'
import PageLayout from '../../platforms/PageLayout'
import NavBar from '../../components/NavBar'
import './all-features.scss'
// 改动说明（v2.13.2 菜单收敛）：列表与路由改由共享 ./menu 提供，消除与我的页四宫格的分叉
import { MY_MENU_ITEMS, MY_MENU_ROUTES, MY_GRID_KEYS, MY_GRID_MAX, normalizeGridKeys } from './menu'
// 改动说明（v1.9.0）：快捷卡片保存走服务端偏好，保存后 fetchProfile 让「我的」页即时刷新
import { updateMyGridKeys } from '../../services/user'
import { useAuthStore } from '../../stores/auth'
import { showTip } from '../../utils/toast'

// 编译期配置：禁用外层 ScrollView，滚动由 PageLayout 内部统一提供
definePageConfig({ disableScroll: true })

// 全部功能列表（唯一数据源见 ./menu）
const featureList = MY_MENU_ITEMS

export default function AllFeaturesPage() {
  // 全局字号缩放 + 主题色板
  const fs = useFs()
  const t = useTheme()
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const authUser = useAuthStore((s) => s.user)
  // 编辑态与当前勾选（未进入编辑时为空，进入时按服务端配置或默认组合初始化）
  const [editing, setEditing] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const handleClick = (key: string) => {
    const url = MY_MENU_ROUTES[key]
    if (url) {
      Taro.navigateTo({ url })
      return
    }
    Taro.showToast({ title: '功能暂未上线', icon: 'none' })
  }

  /** 进入编辑：未登录先引导登录；已设置过用服务端组合，否则用默认 7 个 */
  const startEdit = () => {
    if (!isLoggedIn) {
      showTip('登录后可自定义快捷卡片')
      return
    }
    setSelected(normalizeGridKeys(authUser?.myGridKeys ?? [...MY_GRID_KEYS]))
    setEditing(true)
  }

  /** 切换某个功能是否出现在我的页快捷卡片中 */
  const toggle = (key: string) => {
    setSelected((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key)
      if (prev.length >= MY_GRID_MAX) {
        showTip(`最多选择 ${MY_GRID_MAX} 个`)
        return prev
      }
      return [...prev, key]
    })
  }

  /** 保存到服务端：成功后刷新 profile，「我的」页 next 次进入即用新组合 */
  const save = async () => {
    if (saving) return
    setSaving(true)
    try {
      await updateMyGridKeys(selected)
      await useAuthStore.getState().fetchProfile()
      setEditing(false)
      showTip('快捷卡片已保存')
    } catch (e: any) {
      // 失败保持编辑态，用户可调整后重试
      showTip(e?.message || '保存失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  /** 编辑态整行点击 = 勾选/取消；普通态点击 = 跳转页面 */
  const handleRowClick = (key: string) => {
    if (editing) toggle(key)
    else handleClick(key)
  }

  return (
    <PageLayout
      nav={
        <NavBar
          title='全部功能'
          showBack
          rightSlot={
            <Text
              style={{ ...fs(14), color: editing ? (saving ? t.textTertiary : t.primary) : t.textSecondary }}
              onClick={editing ? save : startEdit}
            >
              {editing ? (saving ? '保存中…' : '保存') : '编辑'}
            </Text>
          }
        />
      }
    >
      {editing ? (
        <View style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 10, paddingBottom: 10 }}>
          <Text style={{ ...fs(12), color: t.textSecondary }}>
            {`已选 ${selected.length}/${MY_GRID_MAX}，勾选的功能会显示在「我的」页快捷卡片`}
          </Text>
        </View>
      ) : null}
      {featureList.map((item) => {
        const checked = selected.includes(item.key)
        return (
          <View
            key={item.key}
            className='feature-item'
            style={{ backgroundColor: t.bgCard }}
            onClick={() => handleRowClick(item.key)}
          >
            {/* 图标底用 inline 半透明色（8 位 hex 尾缀透明度），RN 支持 */}
            <View className='feature-icon' style={{ backgroundColor: item.color + '20' }}>
              <Icon name={item.icon} size={24} color={item.color} />
            </View>
            <View className='feature-info'>
              <Text className='feature-label' style={{ ...fs(15), color: t.textPrimary }}>{item.label}</Text>
              <Text className='feature-desc' style={{ ...fs(13), color: t.textTertiary }}>{item.desc}</Text>
            </View>
            {editing ? (
              // 勾选圆：RN 不支持 checkbox，用圆形 View + 对勾图标表达
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: checked ? t.primary : t.border,
                  backgroundColor: checked ? t.primary : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {checked ? <Icon name='check' size={14} color='#FFFFFF' /> : null}
              </View>
            ) : (
              <Icon name='chevron_right' size={20} color={t.textTertiary} />
            )}
          </View>
        )
      })}
    </PageLayout>
  )
}