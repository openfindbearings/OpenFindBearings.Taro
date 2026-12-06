// 收货地址文本智能识别（v3.3.0）：纯前端本地解析，不请求服务端、不依赖地图 key。
// 输入形如「张三 13800138000 河南省洛阳市涧西区中州西路15号」，
// 输出收货人 / 电话 / 省 / 市 / 区 / 详细地址，识别结果只填表单，由用户确认后保存。
// 规则顺序：先提电话，再取电话前姓名，然后按省、市、区县旗逐级剥离，剩余作为详细地址。
// 三端（H5 / 小程序 / RN）行为一致。

/** 识别结果 */
export interface ParsedAddress {
  receiverName: string
  phone: string
  province: string
  city: string
  district: string
  detail: string
}

/** 省级行政区（含简称与全称常见写法，按长度倒序匹配避免「内蒙古」被「内」截断） */
const PROVINCES = [
  '内蒙古自治区', '内蒙古', '广西壮族自治区', '广西', '西藏自治区', '西藏', '宁夏回族自治区', '宁夏',
  '新疆维吾尔自治区', '新疆', '香港特别行政区', '香港', '澳门特别行政区', '澳门',
  '北京市', '北京', '上海市', '上海', '天津市', '天津', '重庆市', '重庆',
  '黑龙江省', '黑龙江', '河北省', '河北', '山西省', '山西', '辽宁省', '辽宁', '吉林省', '吉林',
  '江苏省', '江苏', '浙江省', '浙江', '安徽省', '安徽', '福建省', '福建', '江西省', '江西',
  '山东省', '山东', '河南省', '河南', '湖北省', '湖北', '湖南省', '湖南', '广东省', '广东',
  '海南省', '海南', '四川省', '四川', '贵州省', '贵州', '云南省', '云南', '陕西省', '陕西',
  '甘肃省', '甘肃', '青海省', '青海', '台湾省', '台湾'
]

/** 全角空格/各类空白归一 */
function normalize(text: string): string {
  return (text || '').replace(/[\u3000\u00a0]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * 解析一段收货地址文本。
 * 无法识别的字段返回空串，调用方据此提示用户补填。
 */
export function parseAddressText(text: string): ParsedAddress {
  let rest = normalize(text)
  const result: ParsedAddress = { receiverName: '', phone: '', province: '', city: '', district: '', detail: '' }

  // 1. 电话：兼容 138 0013 8000、138-0013-8000 写法
  const phoneMatch = rest.match(/1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}/)
  if (phoneMatch) {
    result.phone = phoneMatch[0].replace(/[\s-]/g, '')
    // 姓名：电话前最近的 2~4 个中文字符
    const before = rest.slice(0, phoneMatch.index ?? 0).trim()
    const nameMatch = before.match(/([\u4e00-\u9fa5]{2,4})\s*$/)
    if (nameMatch) {
      result.receiverName = nameMatch[1]
      before.replace(nameMatch[0], '')
    }
    rest = rest.replace(phoneMatch[0], ' ')
  }

  // 2. 省：按长度倒序匹配，命中后从文本剥离
  for (const p of PROVINCES) {
    if (rest.includes(p)) {
      result.province = p
      rest = rest.replace(p, ' ')
      break
    }
  }

  // 3. 市：优先取「XX市」，直辖市的省即市
  const cityMatch = rest.match(/([\u4e00-\u9fa5]{2,10}市)/)
  if (cityMatch) {
    result.city = cityMatch[1]
    rest = rest.replace(cityMatch[1], ' ')
  } else if (result.province && /北京|上海|天津|重庆/.test(result.province)) {
    result.city = result.province
  }

  // 4. 区/县/旗
  const districtMatch = rest.match(/([\u4e00-\u9fa5]{2,10}(区|县|旗))/)
  if (districtMatch) {
    result.district = districtMatch[1]
    rest = rest.replace(districtMatch[1], ' ')
  }

  // 5. 详细地址：剥离后剩余（去掉姓名残留与多余标点）
  let detail = normalize(rest)
  if (result.receiverName) detail = detail.replace(result.receiverName, '').trim()
  detail = detail.replace(/^[,，、;；:：\s]+/, '').replace(/[,，、;；:：\s]+$/, '')
  result.detail = detail

  return result
}