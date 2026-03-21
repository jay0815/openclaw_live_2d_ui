<script setup lang="ts">
/**
 * App 组件 - 主应用入口
 * 负责全局鼠标跟踪、空闲检测、窗口拖拽
 */
import { useElementSize } from '@vueuse/core'
import { onMounted, onUnmounted, ref } from 'vue'
import Canvas from './components/Canvas.vue'
import Model from './components/Model.vue'
import { useOpenClawWebSocket } from './composables/useWebSocket'

// DOM 引用
const containerRef = ref<HTMLDivElement>()

// 容器尺寸
const { width, height } = useElementSize(containerRef)

// 组件状态
const componentState = ref<'pending' | 'loading' | 'mounted'>('pending')

// 模型文件路径
const modelSrc = '/model/penguin.model3.json'

// WebSocket 连接（嘴巴同步、表情控制）
const { mouthOpenSize, connected, expression } = useOpenClawWebSocket()

// ========== 鼠标跟踪 ==========
const focusAt = ref({ x: 0, y: 0 })
let mouseTrackingTimer: ReturnType<typeof setInterval> | null = null

// ========== 空闲检测 ==========
const isIdle = ref(false)
let idleTimeout: ReturnType<typeof setTimeout> | null = null
const IDLE_DELAY_MS = 2500 // 空闲延迟（毫秒）

// ========== 窗口拖拽 ==========
const isDragging = ref(false)
let dragStartX = 0
let dragStartY = 0

/**
 * 启动全局鼠标跟踪
 * 使用 IPC 定期获取鼠标位置（20 FPS）
 */
function startMouseTracking() {
  if (mouseTrackingTimer) return
  mouseTrackingTimer = setInterval(async () => {
    if (!window.electronAPI?.getCursorPosition) return
    const pos = await window.electronAPI.getCursorPosition()
    if (pos && width.value > 0 && height.value > 0) {
      // 转换为归一化坐标 [-1, 1]
      focusAt.value = {
        x: (pos.x / width.value) * 2 - 1,
        y: -((pos.y / height.value) * 2 - 1), // Y 轴翻转
      }
    }
  }, 50) // 20 FPS
}

/**
 * 停止全局鼠标跟踪
 */
function stopMouseTracking() {
  if (mouseTrackingTimer) {
    clearInterval(mouseTrackingTimer)
    mouseTrackingTimer = null
  }
}

/**
 * 重置空闲计时器
 */
function resetIdleTimer() {
  isIdle.value = false
  if (idleTimeout) {
    clearTimeout(idleTimeout)
  }
  idleTimeout = setTimeout(() => {
    isIdle.value = true
  }, IDLE_DELAY_MS)
}

/**
 * 鼠标按下事件处理
 * 支持 Cmd/Ctrl + 鼠标拖动窗口
 */
function onMouseDown(e: MouseEvent) {
  if (!containerRef.value) return
  // 仅在按住 Cmd (Mac) 或 Ctrl 键时启用拖拽
  if (e.metaKey || e.ctrlKey) {
    isDragging.value = true
    dragStartX = e.screenX
    dragStartY = e.screenY
  }
  resetIdleTimer()
}

/**
 * 鼠标松开事件处理
 */
function onMouseUp() {
  isDragging.value = false
  resetIdleTimer()
}

/**
 * 鼠标移动事件处理
 */
function onMouseMove(e: MouseEvent) {
  if (!containerRef.value) return
  
  if (isDragging.value && window.electronAPI) {
    // 计算移动增量
    const deltaX = e.screenX - dragStartX
    const deltaY = e.screenY - dragStartY
    // 通过 IPC 移动窗口
    if (deltaX !== 0 || deltaY !== 0) {
      window.electronAPI.moveWindow(deltaX, deltaY)
    }
    dragStartX = e.screenX
    dragStartY = e.screenY
  }
  resetIdleTimer()
}

/**
 * 鼠标进入窗口事件处理
 */
function onMouseEnter() {
  if (window.electronAPI) {
    window.electronAPI.setIgnoreMouseEvents(false)
  }
  resetIdleTimer()
}

/**
 * 鼠标离开窗口事件处理
 */
function onMouseLeave() {
  if (window.electronAPI) {
    window.electronAPI.setIgnoreMouseEvents(true, { forward: true })
  }
  resetIdleTimer()
}

// 组件挂载时启动鼠标跟踪
onMounted(() => {
  startMouseTracking()
  resetIdleTimer()
})

// 组件卸载时清理
onUnmounted(() => {
  stopMouseTracking()
  if (idleTimeout) {
    clearTimeout(idleTimeout)
  }
})
</script>

<template>
  <div ref="containerRef" class="app-container" @mouseenter="onMouseEnter" @mouseleave="onMouseLeave"
    @mousemove="onMouseMove" @mousedown="onMouseDown" @mouseup="onMouseUp">
    <!-- 连接状态指示器 -->
    <div class="connection-dot" :class="{ connected }" :title="connected ? '已连接' : '未连接'" />

    <Canvas :width="width" :height="height" :resolution="2" :state="componentState">
      <template #default="{ app }">
        <Model v-model:state="componentState" :app="app" :model-src="modelSrc" :width="width" :height="height"
          :scale="1" :mouth-open-size="mouthOpenSize" :expression="expression" :focus-at="focusAt"
          :enable-idle-animation="isIdle"
          @model-loaded="() => { console.log('[🐧] 模型加载完成！'); }"
          @error="(e) => console.error('[🐧] 模型错误：', e)" />
      </template>
    </Canvas>
  </div>
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html,
body,
#app {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: transparent;
}

.app-container {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
}

.connection-dot {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ff4444;
  opacity: 0.6;
  z-index: 100;
  transition: background 0.3s;
}

.connection-dot.connected {
  background: #44ff44;
}
</style>
