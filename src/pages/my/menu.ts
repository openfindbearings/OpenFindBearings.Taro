// 我的功能菜单唯一配置（v2.13.2 收敛）：我的页四宫格与"全部功能"页此前各维护一份
// icon/色/路由，已出现分叉（我的纠错 file_text vs edit、我的寻货 search/sky vs compass/blue）。
// 此处集中为单一数据源，两页按需取子集（四宫格）或全量（全部功能），路由统一。
/** 菜单项：key 为功能键，desc 供全部功能页展示 */
export interface MyMenuItem {
  key: string
  label: string
  icon: string
  color: string
  desc?: string
}

/** 全部功能条目（含 desc，顺序=全部功能页展示顺序） */
export const MY_MENU_ITEMS: MyMenuItem[] = [
  // v3.2.0 我的订单 / 我的权益：交易与资产入口（主流 App 位置：订单在功能之上、权益归资产）
  { key: 'orders', label: '我的订单', icon: 'receipt', color: '#0EA5E9', desc: '兑换订单与寻货单' },
  { key: 'rights', label: '我的权益', icon: 'award', color: '#F59E0B', desc: '已购权益卡与卡券' },
  { key: 'favorites', label: '收藏轴承', icon: 'heart', color: '#EF4444', desc: '我收藏的轴承型号' },
  { key: 'followed', label: '关注商家', icon: 'users', color: '#0EA5E9', desc: '我关注的商家' },
  { key: 'history', label: '浏览历史', icon: 'clock', color: '#10B981', desc: '最近浏览记录' },
  { key: 'corrections', label: '我的纠错', icon: 'edit', color: '#EF4444', desc: '提交记录与审核结果' },
  { key: 'tasks', label: '任务中心', icon: 'gift', color: '#F59E0B', desc: '签到与赚轴承币任务' },
  { key: 'games', label: '游戏中心', icon: 'puzzle', color: '#0EA5E9', desc: '轴承连连看，玩一局赚币' },
  { key: 'achievements', label: '我的勋章', icon: 'award', color: '#A855F7', desc: '点亮勋章与称号' },
  { key: 'points', label: '收支明细', icon: 'list', color: '#14B8A6', desc: '轴承币收支流水' },
  // v3.2.1 寻货入口并入「我的订单」寻货栏，菜单不再单列
  // v1.0.5 评价中心：待评价与已评价合并为一个入口（页内两个页签）
  { key: 'reviews', label: '我的评价', icon: 'star', color: '#F59E0B', desc: '待评价与已提交的评价' },
  { key: 'messages', label: '消息中心', icon: 'bell', color: '#F97316', desc: '系统通知与消息' },
  // v3.3.0 收货地址：兑换实物礼品的收货信息
  { key: 'addresses', label: '收货地址', icon: 'map-pin', color: '#0EA5E9', desc: '管理兑换收货地址' },
  { key: 'settings', label: '设置', icon: 'settings', color: '#64748B', desc: '通用设置与隐私' },
]

/** 我的页四宫格显示顺序（末位"全部功能"由 MY_GRID_ALL_FEATURES 补上）；用户未自定义时的默认组合 */
export const MY_GRID_KEYS = ['favorites', 'followed', 'history', 'tasks', 'corrections', 'rights', 'reviews']

/** 快捷卡片上限（v1.9.0：第 8 格固定为「全部功能」，其余 7 格可由用户自定义） */
export const MY_GRID_MAX = 7

/** 四宫格末位"全部功能"兜底项（非真实页面，点击进全部功能页） */
export const MY_GRID_ALL_FEATURES: MyMenuItem = { key: 'all_features', label: '全部功能', icon: 'layout_grid', color: '#6366F1' }

/** 功能键 → 页面路径（唯一路由表，"全部功能"由调用方单独处理） */
export const MY_MENU_ROUTES: Record<string, string> = {
  orders: '/pages/my/orders',
  rights: '/pages/my/rights',
  favorites: '/pages/my/favorites',
  followed: '/pages/my/followed',
  history: '/pages/my/history',
  corrections: '/pages/my/corrections',
  tasks: '/pages/my/tasks',
  reviews: '/pages/my/reviews',
  games: '/pages/games/index',
  achievements: '/pages/my/achievements',
  points: '/pages/my/points',
  messages: '/pages/notifications/index',
  addresses: '/pages/my/addresses',
  settings: '/pages/my/settings',
}

/** 旧版快捷卡片键兼容：待评价已并入「我的评价」，映射到 reviews，避免老用户已保存的卡片少一格 */
const GRID_KEY_ALIASES: Record<string, string> = {
  pending_reviews: 'reviews'
}

/** 归一化单个快捷卡片键（旧键 → 新键） */
export function normalizeGridKey(key: string): string {
  return GRID_KEY_ALIASES[key] ?? key
}

/** 归一化并去重（保持原顺序）：我的页渲染与全部功能编辑态初始化共用，保证勾选数与计数一致 */
export function normalizeGridKeys(keys: string[]): string[] {
  const seen = new Set<string>()
  return keys
    .map(normalizeGridKey)
    .filter((k) => {
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
}

/**
 * 取四宫格项（v1.9.0 支持自定义）：附"全部功能"兜底。
 * - keys 为 null/undefined：从未设置，用默认组合 MY_GRID_KEYS
 * - keys 为空数组：用户主动清空，只留「全部功能」
 * - 旧键先归一化并去重，未知功能键（版本增删导致）直接过滤，上限 MY_GRID_MAX
 */
export function getGridMenuItems(keys?: string[] | null): MyMenuItem[] {
  const normalized = normalizeGridKeys(keys ?? MY_GRID_KEYS)
  const items = normalized
    .map((k) => MY_MENU_ITEMS.find((i) => i.key === k))
    .filter((i): i is MyMenuItem => !!i)
    .slice(0, MY_GRID_MAX)
  return [...items, MY_GRID_ALL_FEATURES]
}