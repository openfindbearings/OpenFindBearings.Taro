// 权益封面组件（v3.1.0）：底图 + 动态叠字（时长、适用对象）。
// 与商品卡同款骨架的封面区，商城权益 tab 与权益详情页共用。
// 后续优惠券卡复用同一模式：底图 + 面值/门槛叠字，不为每种时长、面值单独出图。
// RN 约束：position absolute 仅用于父容器内叠加，不使用 fixed；颜色为卡面专用白色系，不随主题反转。
import { View, Text, Image } from '@tarojs/components'
import { useFs } from '../../hooks/useFontScale'

/** 底图映射：product=商品置顶（蓝紫金）/ demand=寻货置顶（青蓝银） */
const COVERS: Record<string, any> = {
  product: require('../../assets/benefits/pin-product-cover.jpg'),
  demand: require('../../assets/benefits/pin-demand-cover.jpg')
}

/** 权益封面属性 */
export interface BenefitCoverProps {
  /** 卡面底图类型 */
  variant: 'product' | 'demand'
  /** 叠字主值（时长数字，如 24） */
  badge: string
  /** 叠字单位（默认「小时」；券可传「折」等） */
  unit?: string
  /** 左上角标签（如「商品置顶」） */
  label: string
  /** 封面高度 */
  height?: number
}

/** 权益封面：底图 + 角标 + 大号时长叠字 */
export default function BenefitCover({ variant, badge, unit = '小时', label, height = 110 }: BenefitCoverProps) {
  const fs = useFs()
  return (
    <View style={{ position: 'relative', width: '100%', height, overflow: 'hidden' }}>
      <Image src={COVERS[variant]} style={{ width: '100%', height: '100%' }} mode='aspectFill' />
      <View style={{ position: 'absolute', left: 10, top: 9, paddingLeft: 8, paddingRight: 8, paddingTop: 3, paddingBottom: 3, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.3)' }}>
        <Text style={{ ...fs(11), color: '#FFFFFF' }}>{label}</Text>
      </View>
      <View style={{ position: 'absolute', right: 12, bottom: 6, display: 'flex', flexDirection: 'row', alignItems: 'flex-end' }}>
        <Text style={{ ...fs(26, true), color: '#FFFFFF' }}>{badge}</Text>
        {unit ? <Text style={{ ...fs(11), color: 'rgba(255,255,255,0.85)', marginLeft: 2, marginBottom: 4 }}>{unit}</Text> : null}
      </View>
    </View>
  )
}