// RN 端专属全局入口（v1.7.0 安全区标准改造）
// 背景：Taro RN 不内置 SafeAreaProvider，若按标准 RN 做法需要在应用根包一层
// SafeAreaProvider，NavBar/TabBar 才能用 useSafeAreaInsets() 取状态栏与底部内缩。
// 此文件为 .rn.tsx 平台入口，仅 RN 端构建被解析（H5/小程序仍走 app.tsx），
// 避免在共享入口引入 react-native-safe-area-context 导致跨端解析失败。
// 改动说明：相较 app.tsx，仅 render 外层包 SafeAreaProvider，启动逻辑经 appShared 完全一致。
// 原文件缺 boot 接线（登录态恢复/隐私弹窗/主题字体初始化全都没跑），冷启动丢登录态的根因
import { Component, PropsWithChildren } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { bootOnce, preloadMerchantState } from './appShared'
import PrivacyDialog from './components/PrivacyDialog'
import ConfirmDialog from './components/ConfirmDialog'
import MerchantSwitchSheet from './components/MerchantSwitchSheet'
import ErrorBoundary from './components/ErrorBoundary'
import GlobalBackGuard from './components/GlobalBackGuard'
import AppLockGate from './components/AppLockGate'
// 改动说明：不再引入 app.scss——该文件只有 H5/小程序的 DOM 标签选择器（view/taro-input-core 等）
// 与 @charset 输出，RN 端全部被忽略，反而在 RN 构建时刷 stylelint 告警

class App extends Component<PropsWithChildren> {
  componentDidMount() {
    bootOnce()
  }

  componentDidShow() {
    preloadMerchantState()
  }

  render() {
    // 标准 RN：根节点由 SafeAreaProvider 包裹，安全区内缩经 useSafeAreaInsets() 获取
    // 改动说明：挂载 PrivacyDialog（RN 原生 Modal 自绘隐私弹窗），接收 showPrivacyDialog() 信号
    return (
      <SafeAreaProvider>
        {/* 改动说明（2026-11-29 修复）：两个组件引入后一直没挂载，RN 端既没有渲染兜底（白屏防护）
            也没有实体返回键统一处理 */}
        <ErrorBoundary>
          <GlobalBackGuard />
          {/* 改动说明（2026-12-14 应用门禁）：开启指纹后，切后台超过 5 分钟回前台需指纹解锁；
              退出登录后无凭证则自动放行。小程序/H5 端该组件为空实现（不拦截）。 */}
          <AppLockGate>
            {this.props.children}
          </AppLockGate>
        </ErrorBoundary>
        <PrivacyDialog />
        <ConfirmDialog />
        <MerchantSwitchSheet />
      </SafeAreaProvider>
    )
  }
}
export default App