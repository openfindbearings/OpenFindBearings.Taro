// 应用门禁遮罩（默认端：小程序 / H5）
// 小程序与 H5 没有系统级安全存储与可靠的生物识别门禁（详见 services/biometric/index.ts），
// 本组件在这些端不做任何拦截，直接渲染子节点。
// RN 端由同目录 index.rn.tsx 覆盖（Metro 按 .rn.tsx 后缀优先解析）。
import type { PropsWithChildren } from 'react'

/** 应用门禁（默认端：无拦截） */
export default function AppLockGate({ children }: PropsWithChildren) {
  return <>{children}</>
}
