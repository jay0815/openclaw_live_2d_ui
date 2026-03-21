export {}

declare global {
  interface Window {
    electronAPI?: {
      /** 设置鼠标事件穿透 */
      setIgnoreMouseEvents: (ignore: boolean, opts?: { forward: boolean }) => void
      /** 启动窗口拖拽 */
      startWindowDrag: () => void
      /** 移动窗口位置 */
      moveWindow: (deltaX: number, deltaY: number) => void
      /** 获取全局鼠标位置（相对于窗口） */
      getCursorPosition: () => Promise<{ x: number; y: number }>
    }
  }
}
