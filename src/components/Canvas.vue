<script setup lang="ts">
/**
 * Canvas 组件 - PixiJS 画布初始化和管理
 * 负责创建 PixiJS 应用、渲染 Live2D 模型
 */
import { Application, Ticker, extensions, TickerPlugin } from 'pixi.js'
import { Live2DModel } from 'pixi-live2d-display/cubism4'
import { onMounted, onUnmounted, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  width: number
  height: number
  resolution?: number
  maxFps?: number
}>(), {
  resolution: 2,
  maxFps: 0,
})

const componentState = defineModel<'pending' | 'loading' | 'mounted'>('state', { default: 'pending' })

const containerRef = ref<HTMLDivElement>()
const isCanvasReady = ref(false)
const pixiApp = ref<Application>()
const canvasElement = ref<HTMLCanvasElement>()

/**
 * 解析最大帧率限制
 * @param limit 帧率限制值
 * @returns 处理后的帧率（0 表示无限制）
 */
function resolveMaxFps(limit?: number) {
  if (!limit || limit <= 0)
    return 0

  return Math.max(1, Math.round(limit))
}

/**
 * 安装渲染守卫 - 捕获渲染错误并停止 ticker
 * @param app PixiJS 应用实例
 */
function installRenderGuard(app: Application) {
  const guardedRender = () => {
    try {
      app.render()
    }
    catch (error) {
      console.error('[Live2D] Pixi 渲染错误', error)
      app.ticker.stop()
    }
  }

  app.ticker.remove(app.render, app)
  app.ticker.add(guardedRender)
  app.ticker.maxFPS = resolveMaxFps(props.maxFps)
}

/**
 * 初始化 PixiJS 画布
 * @param parent 父容器元素
 */
async function initPixiStage(parent: HTMLDivElement) {
  componentState.value = 'loading'
  isCanvasReady.value = false

  // 注册 Live2D Ticker 和 PixiJS 插件
  Live2DModel.registerTicker(Ticker)
  extensions.add(TickerPlugin)

  // 创建 PixiJS 应用（透明背景、无边框）
  pixiApp.value = new Application({
    width: props.width * props.resolution,
    height: props.height * props.resolution,
    backgroundAlpha: 0,
    preserveDrawingBuffer: true,
    autoDensity: false,
    resolution: 1,
    hello: false,
  })

  // 禁用 PixiJS 事件系统（我们手动处理交互）
  // 防止 PixiJS v7 的传播路径错误
  pixiApp.value.stage.eventMode = 'none'

  // 安装渲染守卫
  installRenderGuard(pixiApp.value)
  pixiApp.value.stage.scale.set(props.resolution)

  // 获取画布元素
  canvasElement.value = pixiApp.value.view as unknown as HTMLCanvasElement

  // 设置画布样式（响应式）
  canvasElement.value.style.width = '100%'
  canvasElement.value.style.height = '100%'
  canvasElement.value.style.objectFit = 'cover'
  canvasElement.value.style.display = 'block'

  // 添加到父容器
  parent.appendChild(pixiApp.value.view as unknown as Node)

  isCanvasReady.value = true
  componentState.value = 'mounted'
}

/**
 * 处理窗口大小变化
 */
function handleResize() {
  if (pixiApp.value) {
    // 更新内部渲染分辨率
    pixiApp.value.renderer.resize(props.width * props.resolution, props.height * props.resolution)
    pixiApp.value.stage.scale.set(props.resolution)
  }
}

// 监听窗口大小和分辨率变化
watch([() => props.width, () => props.height, () => props.resolution], handleResize)

// 监听最大帧率变化
watch(() => props.maxFps, (limit) => {
  if (pixiApp.value)
    pixiApp.value.ticker.maxFPS = resolveMaxFps(limit)
})

// 组件挂载时初始化画布
onMounted(async () => containerRef.value && await initPixiStage(containerRef.value))

// 组件卸载时销毁画布
onUnmounted(() => pixiApp.value?.destroy())

/**
 * 捕获当前帧（用于截图）
 * @returns 图片 Blob 或 null
 */
async function captureFrame() {
  const frame = new Promise<Blob | null>((resolve) => {
    if (!canvasElement.value || !pixiApp.value)
      return resolve(null)

    try {
      pixiApp.value.render()
    }
    catch (error) {
      console.error('[Live2D] 捕获帧时渲染错误', error)
      return resolve(null)
    }

    canvasElement.value.toBlob(resolve)
  })

  return frame
}

/**
 * 获取画布元素
 * @returns HTMLCanvasElement 或 undefined
 */
function getCanvasElement() {
  return canvasElement.value
}

// 暴露给父组件的方法
defineExpose({
  captureFrame,
  canvasElement: getCanvasElement,
})

// HMR 时的清理逻辑
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    console.warn('[开发] HMR 销毁时触发完整重载')
    window.location.reload()
  })
}
</script>

<template>
  <div ref="containerRef" h-full w-full>
    <slot v-if="isCanvasReady" :app="pixiApp" />
  </div>
</template>
