/**
 * 本地最小类型声明：项目只装了 react 的类型，`react-dom` 仅在客户端弹层里用于 createPortal。
 * 打包时由宿主提供的 react-dom 运行时解析。
 */
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react'
  export function createPortal(
    children: ReactNode,
    container: Element | DocumentFragment,
    key?: string | null,
  ): ReactPortal
}