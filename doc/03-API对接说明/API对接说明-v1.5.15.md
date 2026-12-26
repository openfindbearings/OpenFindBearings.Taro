# Taro API 对接说明 v1.5.15

## 概述

Taro 前端通过 Mobile BFF（`<your-bff-domain>/mobile/*`）访问后端 API，不直连 API 或 Identity。本文档说明前端调用 BFF 的接口清单、请求/响应结构、错误处理。

## 变更日志

### v1.5.15 (2026-12-26)

- **新增公开登录能力接口**：`GET /mobile/auth/login-capabilities`（匿名）由 BFF 透传 Identity 能力；`src/services/config.ts` 补 `API.LOGIN_CAPABILITIES`；新增 `src/services/loginCapabilities.ts`（`getLoginCapabilities`/`isScenarioAvailable`/`FALLBACK_LOGIN_CAPABILITIES`），登录页据此动态显隐短信、密码、微信小程序、一键登录、抖音/支付宝小程序入口。
- 响应结构：`{ success, password, sms, social, scenarios }`；仅布尔值与场景键，无任何密钥；失败时前端返回必需项兜底。

### v1.5.14 (2026-12-13)

- **认证端点常量与现网对齐**：`src/services/config.ts` 的 `API` 认证段同步实际调用——删除已下线的 `REGISTER`（注册统一走验证码登录即注册）与 `DELETION`（注销入口已移除），新增 `LOGIN_SOCIAL`、`BIND_SOCIAL`、`BIND_PHONE`、`MY_LOGINS`（账号与安全页第三方绑定状态与手机号绑定/换绑）。
- 认证接口汇总同步：`POST /mobile/auth/{login,login-sms,send-code,social-login,bind-social,bind-phone,refresh,logout}` + `GET /mobile/auth/logins`。
- 同版追加：`GET /mobile/auth/login-capabilities`（公开登录能力，匿名，登录页动态显隐入口）。

### v1.5.13 (2026-12-03)

- **我的页快捷卡片支持自定义（+1 接口）**：`GET /mobile/profile` 响应新增 `myGridKeys`（`string[] | null`，null 表示从未设置 → 前端用默认 7 个，空数组表示用户主动清空 → 只留「全部功能」）。
- 新增 `PUT /mobile/my-grid-keys`，body `{ keys: string[] }`，最多 7 个功能键；服务端去重保序、只校验格式与数量，未知 key 由前端过滤。
- 前端：`pages/my/menu.ts` 的 `getGridMenuItems(keys?)` 按服务端组合派生；`pages/my/all-features.tsx` 增加「编辑/保存」选择态；`pages/my/index.tsx` 改为订阅 `authUser.myGridKeys` 动态渲染（原模块级常量已移除）。

### v1.5.12 (2026-11-07)

- **令牌刷新失败分流**：`services/request.ts` 的刷新结果由布尔改为三态 `ok / expired / transient`。
  - `2xx` 且拿到新令牌 = `ok`，照旧重放原请求。
  - `4xx`（`429` 除外）= `expired`，即 refresh token 真失效（过期 / 换设备 / 被吊销），清本地令牌并抛 `UNAUTHORIZED` 提示重新登录。
  - 网络异常、超时、`5xx`、`429` = `transient`，属于服务端临时不可用（BFF 或 Identity 正在重启、限流），**保留登录态**，抛 `ApiError('网络不稳定，请稍后重试', 'NETWORK_ERROR', 0)`，用户重试即可恢复。
- **修复的行为**：此前任何一次刷新失败（含网络异常）都会 `clearTokens()`，服务重启抖动一次就把全端用户踢下线，表现为"App 老是莫名退出登录"。现仅真失效才登出。
- **`ensureAccessToken()` 语义同步**：只有 `ok` 才返回令牌，`transient` 返回 `null` 但不清令牌。

### v1.5.11 (2026-11-06)

- **新增商品批量维护**：`POST /mobile/merchant/bearings/batch`，请求体 `{ action, ids, percent?, restockEta? }`，`action` 取 `onshelf` / `offshelf` / `restock` / `pricePercent` / `delete`，单次最多 100 件。
- **响应**：`{ succeeded, skipped, results[] }`，每项 `id` / `success` / `message` / `oldPriceDescription` / `newPriceDescription`；个别失败不回滚整批，前端按 `results` 展示跳过原因。
- **前端封装**：`services/merchant.ts` 新增 `batchMyBearings()`；改价走 `pricePercent`，百分比范围 -80～200，先本地预览（同一文本规则）再提交。
- **行为差异**：上架对未通过商品等价于提交审核；已通过商品改价后重新送审，通过前商城不展示。

### v1.5.10 (2026-11-03)

- **互联网来源电话不再脱敏**：`MerchantDetail.contact.mobile` 与 `BearingMerchant.contactPhone` 现为完整号码（API v1.59.8 起去掉 `138****1234` 脱敏），型号详情「在售商家」行与商家详情页均改为可点药丸并调用 `utils/phone` 唤起拨号（H5 `tel:`、小程序 `Taro.makePhoneCall`、RN `Linking`）。
- **轴承详情底部动作区重排（无接口变更）**：主行动「寻这个型号」通栏，收藏 / 分享货源 / 纠错三等分；分享仍走 `ShareButton`，行为不变。

### v1.5.9 (2026-11-02)

- **`GET /mobile/sourcing/merchant/demands` 新增 `canManage`**：`isMine` 保留为"当前用户是经办人"（展示"由我发布"），新增 `canManage` = 经办人本人或本店在职管理员。寻货发布页的删除、转公开、多选入口改按 `canManage` 出/藏；服务端取消/转公开/选定/批量删除同样接受管理员代办（返回 403 时文案提示无管理权限）。
- **页面数据源调整（无接口变更）**：原寻货发布页的"为你匹配"数据源 `GET /mobile/sourcing/matched` 改由寻货应答页消费；寻货发布页只消费 `/merchant/demands`。

### v1.5.8 (2026-11-01)

- **商家等级徽章统一**：搜索商家列表的 `Merchant` 新增 `grade`/`gradeDisplay`（与 `MerchantDetail`、`BearingMerchant` 对齐，BFF v1.8.19 透传）。三处列表——搜索"商家"Tab、型号详情在售商家行、商家详情头部——统一渲染"身份徽章（已认证/未认证）+ 等级徽章"，搜索行不再只写一句"· 已认证"。
- **等级阶梯口径**：互联网 → 普通 → 铜牌 → 银牌 → 金牌。`isInternetSource=true` 的商家在库里同为 `Ordinary`，但无账号、尚未入驻，前端显示「互联网」描边灰标签，不再与「普通」并列；「普通」为实心石板灰（`#64748B`），铜/银/金沿用彩牌配色。
- **实现位置**：文案与配色由 `utils/level.ts` 的 `getMerchantGradeBadge(rank, isInternetSource)` 计算，渲染统一走新增组件 `components/MerchantBadge`（`rank` 取 `MerchantDetail` 的枚举名换算、`BearingMerchant.grade`、`Merchant.grade` 换算后的序数）。

### v1.5.7 (2026-10-30)

- **互联网数据展示**：商家详情页 `MerchantDetail` 新增 `isInternetSource`/`contact`——互联网来源商家顶部显示「互联网数据 · 未经平台核实」，联系方式按公开数据口径展示（手机已由服务端脱敏、固话原样）；认证商家仍为「邀请报价后互给」，其他未认证商家为「暂不接收邀约」。
- **型号详情在售商家**：`BearingMerchant` 新增 `isInternetSource`/`contactPhone`，未认证段行内加「互联网数据」小标并在报价后展示脱敏电话。
- **搜索结果分流**：`Bearing` 新增 `verifiedMerchantCount`——大于 0 显示「N 家认证商家有货」并给「寻货」按钮（带型号 + `bearingId` 预填跳发布页，发布页自动勾选有货认证商家）；为 0 显示「暂无认证商家货源 · 仅供参考」，不提供寻货入口。

### v1.5.6 (2026-10-29)

- **意见反馈**：新增 `pages/my/feedback`（设置页「帮助」组入口），页内两个分段——提交反馈（分类 chips 4 项、内容 5–1000 字计数、附件最多 3 张、联系方式选填）/ 我的反馈（状态徽标 + 内容 + 图片 + 平台回复 + 时间）。
- **接口**：`POST /mobile/me/feedback/images`（multipart，`uploadFeedbackImage`）、`POST /mobile/me/feedback`（`submitFeedback`）、`GET /mobile/me/feedback`（`getMyFeedbacks`）。
- **口径提示**：提交需登录；每日上限由 API `Business.FeedbackDailyLimit` 控制（默认 5 条），超限与内容校验失败原因经 `message` 透传；附件在提交前先上传，未提交不产生服务端记录。

### v1.5.5 (2026-10-27)

- **商品实拍图**：`pages/merchant/manage.tsx` 新增商品图管理——新建时先选本地图（最多 3 张），创建成功后按返回 `id` 自动上传；编辑区内可添加、删除、设为首图，首图决定商城/商品卡展示。
- **接口**：`POST /mobile/merchant/bearings/{id}/images`（multipart）、`DELETE .../images?url=`、`PUT .../images/order`；`createMyBearing` 返回值新增 `id`。
- **展示**：商城卡片、店铺页商品行、型号详情「在售商家」优先显示商家实拍图（`coverImageUrl`），无图时商城回退型号主图、在售商家行只剩文字/店铺图标；首页搜索与型号详情顶部仍用平台主图。
- **口径提示**：已上架商品改图/删图/换首图后自动重新送审，审核通过前商城暂不展示。

### v1.5.4 (2026-10-25)

- **邀请候选改用服务端判定**：`GET /mobile/bearings/{id}/merchants` 的响应新增 `invitable`（认证 + 生效 + 未软删）。发布页有货候选与详情页「邀请」入口改按此过滤，避免把停用/软删商家勾进邀请单导致整单被拒；商家主页在商家未认证或非生效时把「邀请报价」改为只读提示"该商家暂不接收邀约"。
- **预填收件人不再残留**：从详情页带 `bearingId` 进入发布页时，预填收件人并入勾选集合后即清空 `preInvited`；改型号、取消关联、选中新候选都会清空。原实现用渲染期闭包判断，永远清不掉，用户取消勾选后仍会按旧预填发出。
- **清单请求防串号**：有货商家清单加载加请求序号，改型号/取消关联后丢弃迟到响应（原会回填旧清单并默认全选）；预填商家被过滤（未认证/停用/自家）时提示"部分指定商家不可邀请，请重新选择"。
- **商城失败态**：`pages/mall/index.tsx` 加载失败时显示"货源加载失败"与「重新加载」，不再与"暂无认证商家货源"共用文案。
- **预填写入改 await**：搜索结果行「发布寻货」先 `await` 写完 storage 再跳转，避免发布页读到空预填。

### v1.5.3 (2026-10-25)

- **商城货源流口径变更**：`GET /mobile/mall/feed` 只返回**认证商家**的**出售中**商品（API 侧固定认证过滤，并补商家有效性过滤）。未认证商家与互联网来源数据不再进商城，只在型号详情的"参考在售"段出现。
- 前端影响：商城页（`pages/mall/index.tsx`）空态文案区分两种情形——有搜索词/筛选条件时提示"没有匹配的认证商家货源"，无条件时提示"暂无认证商家货源"并引导去搜索型号看市场在售参考。请求参数与响应结构不变。

### v1.5.2 (2026-10-25)

- `searchMerchants` 参数补齐并新增 `excludeInternet`（对齐 BFF v1.8.13）：发布页「其他认证商家」候选必须排除互联网来源商家——这类商家没有账号、收不到站内信，混进候选会出现"已通知 N 家"实际无人收到。
- 搜索结果页（`pages/home/search.tsx`）轴承结果行新增「发布寻货」入口：预填型号/品牌/`bearingId` 后进发布页，与轴承详情入口共用 `sourcing_publish_prefill`；行内按钮需 `stopPropagation`，避免小程序 tap 冒泡先跳详情。
- 发布页（`pages/discover/publish.tsx`）型号输入改为联想（≥2 字、300ms 防抖、候选 8 条），选中即绑定 `bearingId` 并拉有货商家；邀请候选拆「有货认证商家（默认全选）」与「其他认证商家（折叠 + 搜索，默认不勾）」，收件人一律显式提交勾选集合。

### v1.5.1 (2026-10-22)

- 请求统一入口 `services/request.ts` 在发送前补「确保令牌可用」：`auth=true` 且内存中无 access token 时先 `await ensureAccessToken()`（内部单飞，并发请求只触发一次刷新），再发请求。
- 起因：access token 仅存内存，冷启动/热重载后为空而持久化 refresh token 仍在，首批并发请求（profile、会话未读数、站内信未读数）不带 `Authorization` 被 BFF 判未登录返回 401，控制台留红字后再由 401 分支刷新重放。改动后首发即带令牌，401 往返与其红字记录消失。
- 失败路径不变：refresh 不可用仍清空令牌并抛「登录已过期」；`auth=false`（登录/发码等）不进入该分支。

### v1.5.0 (2026-09-16)

- 媒体图片改**独立 nginx 媒体服务直出**（`/media/**`），BFF `/mobile/media` 代理转发退役（应用不应逐字节代理图片，反模式）。
- URL 契约治本：库内只存**相对媒体键**（`/images/...`、`/uploads/...`、`/avatars/...`），host 由前端 `getMediaBase()` 拼接；媒体源 base 经站点配置 `Mobile.MediaBaseUrl` 下发并运行时覆盖，换域名/切对象存储免发版。
- `services/config.ts`：新增 `getMediaBase()` + `setMediaBaseUrl()`；`usableImage` 改为相对键拼媒体源（含历史绝对/`/mobile/media` 前缀兼容归一），不再走 `/mobile/media`。
- 预置头像改**打包进客户端本地**（`src/assets/avatars/p1-6.png`），`PRESET_AVATARS` → `PRESET_AVATAR_KEYS`（存稳定键、展示映射本地图），不再依赖服务端下发。
- 新增 `components/MediaImage`：统一 `usableImage` + `onError` 回退占位图标，修复"解析出地址却加载失败时显示空白"（首页搜索结果轴承图症状）；接入 search / home / bearingDetail。
- 启动引导 `bootOnce` 拉站点配置应用 `mediaBaseUrl`。

### v1.4.0 (2026-09-15)

- 分发模式由"CI 推送"改为"集群拉取"：跨境 `kubectl cp` 上行仅 ~50KB/s 且发布时长时间阻塞 CI、需集群凭据，全部删除。CI 回归纯构建 + 传 GitHub Release。
- 新增 `deploy/apk-server/apk-server.yml` 内 CronJob `openfindbearings-apk-sync`（每晚 4 点北京时间）：从 GitHub Release API 取最新规范版本（按发布时间序）→ 用资产自带 sha256 校验/`wget -c` 断点续传拉取分包到 `/dl` → 两包齐备才 psql 写 `Mobile.AppVersion`（弹窗文案为固定模板"发现新版本 X，建议更新"，Admin 可覆盖）；拉不完不宣告、下轮续传。
- 客户端检查逻辑不变：无论落后多少个版本，只与服务端单一"最新版指针"比较、只下载最新版拼名文件，无逐版本升级概念。

### v1.3.0 (2026-09-14)

- 新增版本更新对接：`API.VERSION_CHECK = /mobile/version/check`（BFF 匿名代理到 API `/api/mobile/version/check`），`services/update.ts` 统一三端策略。
- 新增 `utils/version.ts` / `utils/version.rn.ts`：版本号单一来源——H5/小程序读编译期常量 `__APP_VERSION__`（`config/index.ts` 从 `package.json` 注入），RN 读安装包 `versionName`（`android/app/build.gradle` 亦从 `package.json` 解析）；发布只改 `package.json` 一处。
- 版本更新三端：RN/Android 走原生 `ApkUpdate` 模块（`DownloadManager` 下载 + 进度事件 `ApkUpdateProgress` + FileProvider 拉起安装）；H5 提示刷新；小程序 `getUpdateManager` 重启生效。
- 版本号比较由后端按 SemVer 2.0 完成（含 `rc.N` prerelease），前端不做比较逻辑，仅按 `hasUpdate/isForceUpdate` 展示。
- 启动静默检查每日一次（`last_version_check_ts` 节流），设置页"版本更新"行为手动检查（可提示"已是最新版本"）。
- 修复：`getSiteConfig()` 原 404（BFF 缺 `/mobile/config` 代理），本次补齐匿名代理。

### v1.2.0 (2026-09-11)

- 新增个人业务服务层 `user.ts`：收藏、关注、浏览历史、资料编辑、头像上传全部接口。
- 新增 `config.ts` 常量：`API` 对象统一管理所有端点路径（30+ 常量），`PRESET_AVATARS` 预置头像数组。
- 新增 `usableImage` 升级：相对路径自动走 BFF 媒体代理 `/mobile/media/**` 转发。
- 新增 `ProfileInfo` 聚合资料接口：Identity 账号信息 + API 业务资料（收藏/关注计数、商家绑定）。
- 新增收藏/关注 toggle + check 接口：详情页红心/关注按钮状态回显与切换。
- 新增浏览历史：轴承/商家分页查询、上报浏览、删除单条、清空全部。
- 新增资料编辑：昵称/头像/职业/公司/行业部分更新（BFF 双写 Identity + 业务库）。
- 新增头像上传：`Taro.uploadFile` multipart 旁路，预置 6 张 + 相册选图。

### v1.1.0 (2026-09-08)

- 校正 `getBaseUrl`：实际用 `process.env.TARO_ENV`（编译期常量）分支，非 `Taro.getEnv()`；RN/小程序返回绝对地址 `https://<your-bff-domain>`，H5 返回 `''`（dev proxy）。
- 校正请求封装：实际导出的是 `request(url, { method, data, auth })`，公开请求传 `auth: false`（非 `requestPublic`）。
- 新增 `buildQuery`（手写 query，规避 Hermes 无 `URLSearchParams.set`）与 `usableImage`（仅绝对 http 地址才渲染图片）。
- 校正商家/首页商家字段（companyName/type/productCount/logoUrl，contact→contactPerson）。
- 校正用户资料路径：`/mobile/profile`、`/mobile/favorites`、`/mobile/followed`（非 `/mobile/profile/*`）。
- 校正分页结构：`PagedData` 实际无 `totalPages`（仅 items/totalCount/page/pageSize）。
- 新增：搜索页四类 Tab、轴承/商家详情页对接说明。

### v1.0.0 (2026-09-01)

- 初始版本。

## 基础配置

### 域名与前缀

```typescript
// src/services/config.ts
export const API_PREFIX = '/mobile'
const BFF_PROD_BASE = 'https://<your-bff-domain>'

export function getBaseUrl(): string {
  if (process.env.TARO_ENV === 'h5') return ''          // H5：相对路径 + dev proxy
  return process.env.TARO_APP_BFF_BASE_URL || BFF_PROD_BASE  // RN/小程序：绝对地址
}
```

> RN 真机/模拟器无 dev proxy，base 必须为绝对地址，否则相对路径请求报 `Network request failed`。

### 请求封装

```typescript
// src/services/request.ts
export async function request<T>(url: string, options?: {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  data?: any
  header?: Record<string, string>
  auth?: boolean   // 默认 true；公开接口传 false
}): Promise<T>
```

- `auth: true` 且已登录时自动附加 `Authorization: Bearer {token}`。
- 返回体自动解 `ApiResponse.data`（BFF 统一 `{success,code,data,message}` 包装）。
- 401 时自动用 `refresh_token` 刷新并重放；失败清 token 抛 `UNAUTHORIZED`。

### 工具函数

```typescript
// src/services/config.ts
// Hermes(RN 0.70) 无 URLSearchParams.set，查询串手写
export function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string
// 仅绝对 http(s) 地址返回，否则 ''（RN 加载相对图片会告警/破图）
export function usableImage(url?: string | null): string
```

### API 端点常量

```typescript
// src/services/config.ts
export const API = {
  // 认证
  LOGIN: '/mobile/auth/login',
  LOGIN_CAPABILITIES: '/mobile/auth/login-capabilities',
  REFRESH: '/mobile/auth/refresh',
  LOGIN_SMS: '/mobile/auth/login-sms',
  LOGIN_SOCIAL: '/mobile/auth/social-login',
  BIND_SOCIAL: '/mobile/auth/bind-social',
  BIND_PHONE: '/mobile/auth/bind-phone',
  MY_LOGINS: '/mobile/auth/logins',
  SEND_CODE: '/mobile/auth/send-code',
  LOGOUT: '/mobile/auth/logout',

  // 首页聚合
  HOME: '/mobile/home',

  // 轴承
  BEARINGS_SEARCH: '/mobile/bearings/search',
  BEARING_DETAIL: (id: string) => `/mobile/bearings/${id}`,
  BEARING_MERCHANTS: (id: string) => `/mobile/bearings/${id}/merchants`,
  BEARING_INTERCHANGES: (id: string) => `/mobile/bearings/${id}/interchanges`,

  // 商家
  MERCHANTS_SEARCH: '/mobile/merchants/search',
  MERCHANT_DETAIL: (id: string) => `/mobile/merchants/${id}`,
  MERCHANT_BEARINGS: (id: string) => `/mobile/merchants/${id}/bearings`,

  // 个人（读）
  PROFILE: '/mobile/profile',
  FAVORITES: '/mobile/favorites',
  FOLLOWED: '/mobile/followed',
  HISTORY: '/mobile/history',

  // 个人（写，BFF /mobile/me/* 代理到 API /api/me/*）
  FAVORITE_TOGGLE: (id: string) => `/mobile/me/favorites/${id}`,
  FAVORITE_CHECK: (id: string) => `/mobile/me/favorites/${id}/check`,
  FOLLOW_TOGGLE: (id: string) => `/mobile/me/follows/${id}`,
  FOLLOW_CHECK: (id: string) => `/mobile/me/follows/${id}/check`,
  HISTORY_BEARINGS: '/mobile/me/history/bearings',
  HISTORY_MERCHANTS: '/mobile/me/history/merchants',
  HISTORY_RECORD_BEARING: (id: string) => `/mobile/me/history/bearings/${id}`,
  HISTORY_RECORD_MERCHANT: (id: string) => `/mobile/me/history/merchants/${id}`,
  HISTORY_CLEAR: '/mobile/me/history/clear',
  PROFILE_UPDATE: '/mobile/me/profile',
  AVATAR_UPLOAD: '/mobile/me/avatar',

  // 配置
  CONFIG: '/mobile/config',
  VERSION_CHECK: '/mobile/version/check',
} as const
```

## 接口清单

### 首页 `home.ts`

`getHome()` → `GET /mobile/home`（auth:false），返回 `HomeData`：

| 字段 | 类型 | 说明 |
|------|------|------|
| hotBearings | HotBearing[] | 热门轴承（最多 10 条） |
| merchants | HomeMerchant[] | 已认证推荐商家（最多 6 条）：id/name/companyName/isVerified/productCount/logoUrl |
| brands | HomeRef[] | 品牌列表（id/name） |
| bearingTypes | HomeRef[] | 类型列表（id/name） |

首页渲染热门轴承（横向卡→轴承详情）与推荐商家（含 logo，→商家详情）。

### 轴承 `bearing.ts`

- `searchBearings({keyword?,brandName?,bearingType?,page?,pageSize?})` → `GET /mobile/bearings/search`，返回 `Paged<Bearing>`。
- `getBearingDetail(id)` → `GET /mobile/bearings/{id}`，返回 `BearingDetail`。
- `getBearingMerchants(id)` → `GET /mobile/bearings/{id}/merchants`，返回 `Paged<BearingMerchant>`（merchantId/merchantName/price/isOnSale）。
- `getBearingInterchanges(id)` → `GET /mobile/bearings/{id}/interchanges`，返回 `Interchange[]`（id/partNumber/brandName/bearingType/confidence）。

```typescript
interface Bearing { id; partNumber; oldNumber?; bearingType; innerDiameter; outerDiameter; width; brandName; image3DUrl?; image2DUrl? }
interface BearingDetail extends 上 + englishName?; weight?; brandCountry?; viewCount; favoriteCount
```

> 图片字段是相对媒体键（`/images/...`、`/uploads/...`、`/avatars/...`），用 `usableImage()` 拼媒体源 base 后渲染；预置键映射到客户端本地资源。渲染统一走 `components/MediaImage`（内含 `onError` 回退占位图标，破图不再显示空白）。

### 商家 `merchant.ts`

- `searchMerchants({keyword?,verifiedOnly?,excludeInternet?,sortBy?,sortOrder?,page?,pageSize?})` → `GET /mobile/merchants/search`，返回 `Paged<Merchant>`。`excludeInternet=true` 排除互联网来源商家（无账号、收不到站内信），寻货邀请候选必用。
- `getMerchantDetail(id)` → `GET /mobile/merchants/{id}`，返回 `MerchantDetail`。
- `getMerchantBearings(id)` → `GET /mobile/merchants/{id}/bearings`，返回 `Paged<MerchantBearing>`。

```typescript
interface Merchant { id; name; companyName?; type?; isVerified; status?; productCount?; logoUrl?; isInternetSource?; grade?; gradeDisplay? }
interface MerchantDetail { id; name; companyName?; type?; contactPerson?; phone?; mobile?; email?; address?; isVerified; status?; grade?; followerCount; productCount; logoUrl? }
interface MerchantBearing { bearingId; bearingPartNumber; oldNumber?; bearingTypeName?; brandName?; innerDiameter?; outerDiameter?; width?; price?; isOnSale }
```

### 搜索页（`pages/home/search.tsx`）

单关键字并发查四类，顶部 Tab：`轴承 / 商家 / 品牌 / 类型`。

- 轴承、商家走后端 `searchBearings`/`searchMerchants`；品牌、类型用 `getHome()` 全量列表前端 `includes` 过滤。
- 每个 Tab 标签显示命中数量（搜索完成后）；完成后自动切到命中数最多的 Tab（并列优先 轴承>商家>品牌>类型）。
- 并发取数用 `Promise.all` + `fetchWithRetry`（仅网络错误重试 2 次，4xx/429 不重试）；`reqId` 丢弃过期响应防连点覆盖；真失败显示"加载失败，请重试"。
- 结果点击：轴承→轴承详情；商家→商家详情；品牌/类型→以该名称为关键字再搜轴承。
- 轴承结果行另有「发布寻货」按钮（v1.5.2）：登录后预填型号/品牌/`bearingId` 进 `pages/discover/publish`，未登录先引导登录；按钮内 `stopPropagation`，避免冒泡到整行跳详情。

### 详情页

- 轴承详情 `pages/home/bearingDetail`：参数 + 在售商家（→商家详情）+ 替代品（→轴承详情）；收藏/纠错登录门槛。
- 商家详情 `pages/merchant/merchantDetail`：logo + 联系信息（电话始终显示，无则"暂无"）+ 在售轴承（→轴承详情）；"入驻商家"标签（isVerified）；关注/纠错登录门槛。

### 认证（`auth.ts`）

`POST /mobile/auth/{login,login-sms,send-code,social-login,bind-social,bind-phone,refresh,logout}` + `GET /mobile/auth/logins`，请求体含 `deviceId`（本地随机 GUID，与刷新一致）。`bind-phone` 以 `mode=bind` 绑新号 / `mode=change` 走旧号+新号双验证；`logins` 返回已绑定的第三方账号（provider `wechatminiprogram`/`douyinminiprogram`），账号与安全页据此展示绑定状态。

### 个人业务（`user.ts`）

#### 资料查询

- `getProfile()` → `GET /mobile/profile`，返回 `ProfileInfo`。

```typescript
interface ProfileInfo {
  id: string; userName: string; phoneNumber: string;
  nickname?: string; avatar?: string; occupation?: number;
  companyName?: string; industry?: string;
  merchantId?: string; merchantName?: string;
  favoriteCount: number; followCount: number;
  isActive: boolean; createdAt: string; lastLoginAt: string;
}
```

#### 资料编辑

- `updateProfile(body)` → `PUT /mobile/me/profile`，请求体 `ProfileUpdateBody`。

```typescript
interface ProfileUpdateBody {
  nickname?: string; avatar?: string; occupation?: number;
  companyName?: string; industry?: string;
}
```

- 返回 `{ success: boolean; message?: string }`。
- BFF 双写：Identity（昵称/头像）+ 业务库（昵称/头像/职业/公司/行业）。

#### 头像上传

- `uploadAvatar(filePath)` → `POST /mobile/me/avatar`（multipart）。

```typescript
// 使用 Taro.uploadFile 旁路（不经 request 拦截器）
const token = await ensureAccessToken()
await Taro.uploadFile({
  url: `${getBaseUrl()}${API.AVATAR_UPLOAD}`,
  filePath,
  name: 'file',
  header: token ? { Authorization: `Bearer ${token}` } : {}
})
```

- 返回 `{ success: boolean; url?: string }`（url 为**相对媒体键** `/uploads/avatars/...`，入库原样存相对，展示经 `usableImage` 拼媒体源；不再返回绝对地址，避免 host 焊进库）。
- 格式限制：jpg/png/webp，≤2MB。
- 预置头像：`PRESET_AVATAR_KEYS`（6 个稳定键 `/avatars/presets/pN.png`，图片打包进客户端本地，展示经 `usableImage` 映射到本地资源，不从服务器取）。

#### 收藏

- `getFavorites(page?, pageSize?)` → `GET /mobile/favorites?page=1&pageSize=20`，返回 `Paged<FavoriteItem>`。
- `toggleFavorite(bearingId, favorited)` → `POST /mobile/me/favorites/{id}`（收藏）或 `DELETE /mobile/me/favorites/{id}`（取消）。
- `checkFavorite(bearingId)` → `GET /mobile/me/favorites/{id}/check`，返回 `{ isFavorited: boolean }`。

```typescript
interface FavoriteItem {
  id: string; createdAt: string;
  bearing: { id: string; partNumber: string; brandName?: string; bearingType?: string };
}
```

#### 关注

- `getFollowedMerchants(page?, pageSize?)` → `GET /mobile/followed?page=1&pageSize=20`，返回 `Paged<FollowedItem>`。
- `toggleFollow(merchantId, followed)` → `POST /mobile/me/follows/{id}`（关注）或 `DELETE /mobile/me/follows/{id}`（取消）。
- `checkFollow(merchantId)` → `GET /mobile/me/follows/{id}/check`，返回 `{ isFollowed: boolean }`。

```typescript
interface FollowedItem {
  id: string; createdAt: string;
  merchant: { id: string; name: string; companyName?: string; isVerified: boolean };
}
```

#### 浏览历史

- `getBearingHistory(page?, pageSize?)` → `GET /mobile/me/history/bearings?page=1&pageSize=20`，返回 `Paged<BearingHistoryItem>`。
- `getMerchantHistory(page?, pageSize?)` → `GET /mobile/me/history/merchants?page=1&pageSize=20`，返回 `Paged<MerchantHistoryItem>`。
- `recordBearingView(bearingId)` → `POST /mobile/me/history/bearings/{id}`（fire-and-forget）。
- `recordMerchantView(merchantId)` → `POST /mobile/me/history/merchants/{id}`（fire-and-forget）。
- `deleteBearingHistory(bearingId)` → `DELETE /mobile/me/history/bearings/{id}`。
- `deleteMerchantHistory(merchantId)` → `DELETE /mobile/me/history/merchants/{id}`。
- `clearHistory()` → `DELETE /mobile/me/history/clear`。

```typescript
interface BearingHistoryItem {
  id: string; bearingId: string; bearingPartNumber: string;
  brandName?: string; viewedAt: string; viewCount: number;
}
interface MerchantHistoryItem {
  id: string; merchantId: string; merchantName: string;
  companyName?: string; viewedAt: string; viewCount: number;
}
```

#### 意见反馈（v1.5.6）

- `uploadFeedbackImage(filePath)` → `POST /mobile/me/feedback/images`（multipart `file`），返回 `{ success, url?, message? }`；走 `uploadFileNormalized` 旁路上传，上传前后的 token 由 `ensureAccessToken` 保证。
- `submitFeedback({ category, content, imageUrls?, contact? })` → `POST /mobile/me/feedback`，返回 `{ success, message }`；`category` 取 `FEEDBACK_CATEGORIES`（0 功能建议 / 1 问题反馈 / 2 内容举报 / 3 其他）。
- `getMyFeedbacks(page?, pageSize?)` → `GET /mobile/me/feedback?page=1&pageSize=20`，返回 `Paged<FeedbackItem>`。

```typescript
interface FeedbackItem {
  id: string; category: string; categoryText: string; content: string; imageUrls: string[];
  status: string; statusText: string; adminReply: string | null; repliedAt: string | null; createdAt: string;
}
```

- 页面 `pages/my/feedback.tsx`：两个分段（提交 / 我的反馈）；图片逐张选择并立即上传（最多 3 张），提交成功后清空表单并切到「我的反馈」；状态徽标：待处理/处理中（`warning`）、已回复（`success`）、已关闭（`tertiary`）。

## 版本更新（`services/update.ts`）

- `checkUpdateOnLaunch()`：启动静默检查（`appShared.bootOnce` 延迟触发），每日节流一次（本地 `last_version_check_ts`），仅发现更新才弹窗。
- `checkUpdateManually()`：设置页"版本更新"行手动检查，无更新也反馈。
- 请求：`GET /mobile/version/check?currentVersion=<本地版本>&platform=<h5|weapp|android|ios>`（`auth:false`）。

```typescript
// 响应（后端已完成 SemVer 比较，前端不做版本大小判断）
interface VersionCheckResult {
  hasUpdate: boolean
  latestVersion: string
  isForceUpdate: boolean
  updateMessage?: string | null
  downloadUrl?: string | null   // APK 下载目录（以 / 结尾）
}
```

三端落地：

| 端 | 行为 |
|----|------|
| RN/Android | `downloadUrl + app-v<版本>-<ABI>.apk` 拼完整地址 → 原生 `ApkUpdate.downloadAndInstall` → `DownloadManager` 下载（通知栏 + `ApkUpdateProgress` 事件刷新 `showLoading`）→ 完成经 FileProvider 拉起系统安装；缺"安装未知应用"权限时跳系统设置页并提示 |
| RN/iOS | 无二进制分发，`hasUpdate` 时回退 `Linking.openURL` 打开下载页 |
| H5 | 服务端部署即最新，仅提示"刷新页面"（`window.location.reload`） |
| 小程序 | `Taro.getUpdateManager()`：`onUpdateReady` 弹窗重启 `applyUpdate()` |

> 版本号单一来源：tag。发布 GitHub Release（tag `vX.Y.Z` 或 `vX.Y.Z-rc.N`）后 CI 自动：以 tag 反写工作区 package.json（不 commit）→ H5/`__APP_VERSION__`/APK `versionName` 与 tag 单源一致 → 构建 APK 传 Release。此后与集群无关——K3s 侧 CronJob `openfindbearings-apk-sync` 每晚 4 点（北京时间）从 Release 拉最新规范版本的分包到 `/dl`（sha256 校验、`-c` 断点续传 + shell 重试循环抗国内链路抖动），两包齐才自动改写 `Mobile.AppVersion`、写固定模板 `Mobile.UpdateMessage`，并清理历史版分包只留当前版；拉不完则不宣告、下轮续。非规范 tag 的 Release 永远不会被同步宣告（纯存档）。仓库里 package.json 允许滞后一个版本；手动改配置仅作为 Admin 兜底手段。

## 错误处理

| 状态码 | 处理 |
|--------|------|
| 200 | 正常解析 `ApiResponse.data` |
| 401 | 刷新 token 重放，失败清 token |
| 404 | 空状态 |
| 429 | 限流（BFF→API 已内部豁免；前端不重试，提示重试） |
| 500/503 | "服务暂不可用" |

## 分页数据结构

```typescript
interface PagedData<T> { items: T[]; totalCount: number; page: number; pageSize: number }
```

> 实际无 `totalPages`，前端按 `Math.ceil(totalCount / pageSize)` 计算总页数。
