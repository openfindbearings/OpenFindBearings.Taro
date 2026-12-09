// 勋章图鉴（RN 入口，v1.4.47 蜜雪式改版；v1.4.49 改原生分页）。
// 与 H5/小程序版结构一致，差异只在切页实现：
//   1. transform 必须用数组形式（RN 不支持 CSS transform 字符串，也不支持 CSS transition）；
//   2. 切页改用 RN 原生 ScrollView 水平分页（horizontal + pagingEnabled）。
// 改动说明（v1.4.49）：原用 PanResponder 手写手势，在 Taro 生产包里 gestureState.dx 方向判定失效
//   （dev 包正常、装包后每滑都 index-1 卡在第一页），改为原生 ScrollView 分页——方向与分页由 RN 保证，
//   不再依赖 PanResponder 的手势状态。同时前后各克隆一页实现无缝循环（滑到末尾继续滑回到开头，视觉转圈）。
import { useEffect, useRef, useState } from 'react'
import { ScrollView as RNScrollView, View as RNView } from 'react-native'
import { View } from '@tarojs/components'
import { useTheme } from '../../hooks/useTheme'
import { useFs } from '../../hooks/useFontScale'
import type { AchievementItem } from '../../services/achievements'
import { ArcTabs, HeroBlock, MedalDetailSheet, MedalPage } from './parts'
import { arcParams, type MedalGalleryProps } from './types'

/** 弧形页签缓动时长（与 H5 版保持一致） */
const DURATION = 280

/**
 * 勋章图鉴（RN）：分类整页切换 + 弧形页签 + 详情浮层。
 * 切页由 RN 原生 ScrollView 分页完成，前后克隆页实现无缝循环。
 */
export default function MedalGallery({ pages, avatarUrl, avatarIcon, name, subtitle, unlockedCount, totalCount, footer }: MedalGalleryProps) {
  const t = useTheme()
  const fs = useFs()
  const n = pages.length
  const [index, setIndex] = useState(0)
  // 连续页码（可为小数）：切页时由 rAF 从旧值缓动到新值，供弧形页签的姿态读取
  const [pos, setPos] = useState(0)
  const posRef = useRef(0)
  const [openItem, setOpenItem] = useState<AchievementItem | null>(null)
  // 图鉴区实测宽度（onLayout 得到），每页宽度与 ScrollView 宽度都用它，保证 pagingEnabled 精确分页
  const [pgW, setPgW] = useState(0)
  const scrollRef = useRef<any>(null)

  // 无缝循环：页数 > 1 时数据源首尾各克隆一页（[末页, ...原页, 首页]）；
  // 真实页在克隆数据里索引 = 原索引 + 1，滑到两端的克隆页后无动画跳回对应真实页。
  const loop = n > 1
  const data = loop ? [pages[n - 1], ...pages, pages[0]] : pages

  // 页码变化时用 rAF 缓动弧形页签：easeOutCubic，约 280ms 停到目标页
  useEffect(() => {
    const from = posRef.current
    const to = index
    if (from === to) return
    const start = Date.now()
    let raf = 0
    const tick = () => {
      const p = Math.min(1, (Date.now() - start) / DURATION)
      const eased = 1 - Math.pow(1 - p, 3)
      const v = from + (to - from) * eased
      posRef.current = v
      setPos(v)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [index])

  // 图鉴区宽度确定或页数变化后，无动画滚到真实第 0 页（克隆数据里索引 1 的位置）
  useEffect(() => {
    if (pgW <= 0) return
    scrollRef.current?.scrollTo({ x: (loop ? 1 : 0) * pgW, animated: false })
  }, [pgW, n, loop])

  /**
   * 弧形页签姿态：把「序号 - 连续页码」的偏移现算成 transform 数组。
   * RN 的 rotate 需要带 deg 的字符串，translateY/scale 用数值。
   */
  const styleFor = (i: number) => {
    const p = arcParams(i - pos)
    return {
      transform: [{ translateY: p.translateY }, { rotate: `${p.rotateDeg}deg` }, { scale: p.scale }],
      opacity: p.opacity,
    }
  }

  /** 点页签切页：同步页码并滚动到对应真实页（克隆数据里真实页索引 = i + 1） */
  const goTo = (i: number) => {
    setIndex(i)
    if (pgW > 0) scrollRef.current?.scrollTo({ x: (loop ? i + 1 : i) * pgW, animated: true })
  }

  /** 滑动停止后按内容偏移算当前页；落在两端的克隆页时无动画跳回真实页，实现无缝循环 */
  const onMomentumEnd = (e: any) => {
    if (pgW <= 0) return
    const x = e?.nativeEvent?.contentOffset?.x ?? 0
    const i = Math.round(x / pgW)
    if (!loop) {
      setIndex(Math.max(0, Math.min(n - 1, i)))
      return
    }
    if (i === 0) {
      // 滑到了克隆的「最后一页」：内容正确，跳回真实最后一页的位置（索引 n）
      setIndex(n - 1)
      scrollRef.current?.scrollTo({ x: n * pgW, animated: false })
      return
    }
    if (i === n + 1) {
      // 滑到了克隆的「第一页」：跳回真实第一页的位置（索引 1）
      setIndex(0)
      scrollRef.current?.scrollTo({ x: pgW, animated: false })
      return
    }
    setIndex(i - 1)
  }

  return (
    <View>
      {/* 1. 深色区：hero 与弧形页签同底 */}
      <View style={{ backgroundColor: '#0F172A', marginLeft: 12, marginRight: 12, borderRadius: 16, paddingTop: 20, paddingBottom: 12 }}>
        <HeroBlock
          avatarUrl={avatarUrl}
          avatarIcon={avatarIcon}
          name={name}
          subtitle={subtitle}
          unlockedCount={unlockedCount}
          totalCount={totalCount}
          fs={fs}
        />
        <ArcTabs pages={pages} index={index} onSelect={goTo} fs={fs} styleFor={styleFor} t={t} />
      </View>

      {/* 2. 图鉴区：RN 原生 ScrollView 水平分页，overflow hidden 裁掉相邻页 */}
      {/* 改动说明（v1.4.49）：手势层改用原生 ScrollView——Taro 的 View 不转发 panHandlers、
          PanResponder 在 Taro 生产包下 dx 方向又会失效，原生滚动分页最稳 */}
      <RNView
        style={{ backgroundColor: t.bgCard, marginLeft: 12, marginRight: 12, marginTop: 12, borderRadius: 16, overflow: 'hidden' }}
        onLayout={(e) => setPgW(Math.round(e.nativeEvent.layout.width))}
      >
        {pgW > 0 && (
          <RNScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onMomentumEnd}
            style={{ width: pgW }}
          >
            {data.map((p, i) => (
              <View key={i} style={{ width: pgW, paddingTop: 14 }}>
                <View style={{ paddingLeft: 14, paddingRight: 14 }}>
                  <MedalPage page={p} width='100%' onOpen={setOpenItem} fs={fs} t={t} />
                </View>
              </View>
            ))}
          </RNScrollView>
        )}

        {/* 页点指示：当前页高亮 */}
        {n > 1 && (
          <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 4, marginBottom: 10 }}>
            {pages.map((p, i) => (
              <View key={p.label} style={{ width: 6, height: 6, borderRadius: 3, marginLeft: 3, marginRight: 3, backgroundColor: i === index ? t.primary : t.border }} />
            ))}
          </View>
        )}
      </RNView>

      {footer}

      <MedalDetailSheet item={openItem} onClose={() => setOpenItem(null)} fs={fs} t={t} />
    </View>
  )
}