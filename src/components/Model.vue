<script setup lang="ts">
/**
 * Model 组件 - Live2D 模型管理
 * 负责模型加载、眼睛跟踪、表情控制、闲暇动画
 */
import type { Application } from 'pixi.js'
import type { PixiLive2DInternalModel } from '../live2d'

import { until, useDebounceFn } from '@vueuse/core'
import { Live2DFactory, Live2DModel, MotionPriority } from 'pixi-live2d-display/cubism4'
import { computed, onUnmounted, ref, shallowRef, toRef, watch } from 'vue'

import {
  useLive2DMotionManagerUpdate,
  useMotionUpdatePluginAutoEyeBlink,
  useMotionUpdatePluginIdleDisable,
} from '../live2d'

import { useLive2DIdleEyeFocus } from '../live2d/animation'

// ========== Props 定义 ==========
const props = withDefaults(defineProps<{
  modelSrc?: string
  app?: Application
  mouthOpenSize?: number
  width: number
  height: number
  paused?: boolean
  focusAt?: { x: number, y: number }
  scale?: number
  expression?: string | null
  enableIdleAnimation?: boolean
}>(), {
  mouthOpenSize: 0,
  paused: false,
  focusAt: () => ({ x: 0, y: 0 }),
  scale: 1,
  expression: null,
  enableIdleAnimation: false,
})

// ========== Emits 定义 ==========
const emits = defineEmits<{
  (e: 'modelLoaded'): void
  (e: 'error', error: Error): void
}>()

// ========== 组件状态 ==========
const componentState = defineModel<'pending' | 'loading' | 'mounted'>('state', { default: 'pending' })

// ========== 模型引用 ==========
const modelSrcRef = toRef(() => props.modelSrc)
const modelLoading = ref(false)
let isUnmounted = false

// ========== PixiJS 应用 ==========
const pixiApp = toRef(() => props.app)
const paused = toRef(() => props.paused)
const focusAt = toRef(() => props.focusAt)
const model = shallowRef<Live2DModel<PixiLive2DInternalModel>>()

// ========== 模型尺寸 ==========
const initialModelWidth = ref<number>(0)
const initialModelHeight = ref<number>(0)

// ========== 嘴巴同步 ==========
const mouthOpenSize = computed(() => Math.max(0, Math.min(1, props.mouthOpenSize)))

// ========== 更新时间 ==========
const lastUpdateTime = ref(0)

// Simple model parameters (replaces pinia store)
const modelParameters = ref({
  angleX: 0,
  angleY: 0,
  angleZ: 0,
  leftEyeOpen: 1,
  rightEyeOpen: 1,
  mouthOpen: 0,
  mouthForm: 0,
  bodyAngleX: 0,
  bodyAngleY: 0,
  bodyAngleZ: 0,
  breath: 0,
  cheek: 0,
})

const live2dIdleAnimationEnabled = ref(false)

// Idle animation instance
const idleAnimation = useLive2DIdleEyeFocus()
let idleAnimationFrame: number | null = null

function startIdleAnimationLoop() {
  if (idleAnimationFrame) return
  function tick() {
    if (!model.value) return
    const internalModel = model.value.internalModel
    if (props.enableIdleAnimation) {
      idleAnimation.update(internalModel, performance.now() / 1000)
    }
    idleAnimationFrame = requestAnimationFrame(tick)
  }
  idleAnimationFrame = requestAnimationFrame(tick)
}

function stopIdleAnimationLoop() {
  if (idleAnimationFrame) {
    cancelAnimationFrame(idleAnimationFrame)
    idleAnimationFrame = null
  }
}

// Watch for enableIdleAnimation prop changes
const live2dAutoBlinkEnabled = ref(true)
const live2dForceAutoBlinkEnabled = ref(false)

/**
 * 设置模型缩放和位置
 * 根据容器大小和模型尺寸计算合适的缩放比例
 * 将模型居中显示
 */
function setScaleAndPosition() {
  if (!model.value) return

  const heightScale = (props.height * 0.95 / initialModelHeight.value)
  const widthScale = (props.width * 0.95 / initialModelWidth.value)
  let scale = Math.min(heightScale, widthScale) * 0.8
  if (Number.isNaN(scale) || scale <= 0) scale = 1e-6

  model.value.scale.set(scale * props.scale, scale * props.scale)
  model.value.x = props.width / 2
  model.value.y = props.height / 2
}

/**
 * 加载 Live2D 模型
 * 创建模型实例、设置动画管理器、初始化企鹅模式
 */
async function loadModel() {
  if (modelLoading.value) return
  modelLoading.value = true
  componentState.value = 'loading'

  // 等待 PixiJS 画布准备就绪
  if (!pixiApp.value?.stage) {
    try {
      await until(() => !!pixiApp.value?.stage).toBeTruthy({ timeout: 1500 })
    } catch {
      modelLoading.value = false
      componentState.value = 'mounted'
      return
    }
  }

  // 移除旧模型（防止事件传播错误）
  if (model.value && pixiApp.value?.stage) {
    try {
      // 禁用事件监听
      model.value.eventMode = 'none'
      model.value.removeAllListeners?.()
      pixiApp.value.stage.removeChild(model.value)
      model.value.destroy()
    } catch (e) {
      console.warn('[🐧] 移除旧模型时出错：', e)
    }
    model.value = undefined
  }

  if (!modelSrcRef.value) {
    modelLoading.value = false
    componentState.value = 'mounted'
    return
  }

  try {
    if (isUnmounted) {
      modelLoading.value = false
      return
    }

    const live2DModel = new Live2DModel<PixiLive2DInternalModel>()
    await Live2DFactory.setupLive2DModel(live2DModel, modelSrcRef.value, { autoInteract: false })

    model.value = live2DModel
    pixiApp.value!.stage.addChild(model.value)
    initialModelWidth.value = model.value.width
    initialModelHeight.value = model.value.height
    model.value.anchor.set(0.5, 0.5)
    setScaleAndPosition()

    // --- Motion manager setup ---
    const internalModel = model.value.internalModel
    const motionManager = internalModel.motionManager

    // Remove eye ball curves from idle to prevent conflicts
    if (motionManager.groups.idle) {
      motionManager.motionGroups[motionManager.groups.idle]?.forEach((motion) => {
        if (!motion?._motionData?.curves) return
        motion._motionData.curves.forEach((curve: any) => {
          if (curve.id === 'ParamEyeBallX' || curve.id === 'ParamEyeBallY') {
            curve.id = `_${curve.id}`
          }
        })
      })
    }

    const motionManagerUpdate = useLive2DMotionManagerUpdate({
      internalModel,
      motionManager,
      modelParameters,
      live2dIdleAnimationEnabled,
      live2dAutoBlinkEnabled,
      live2dForceAutoBlinkEnabled,
      lastUpdateTime,
    })

    motionManagerUpdate.register(useMotionUpdatePluginIdleDisable(), 'pre')
    motionManagerUpdate.register(useMotionUpdatePluginAutoEyeBlink(), 'post')

    const hookedUpdate = motionManager.update as (model: PixiLive2DInternalModel['coreModel'], now: number) => boolean
    motionManager.update = function (m: PixiLive2DInternalModel['coreModel'], now: number) {
      return motionManagerUpdate.hookUpdate(m, now, hookedUpdate)
    }

    // 🐧 咕咕嘎嘎企鹅模式 - 初始设置
    try {
      const coreModel = internalModel.coreModel as any
      const pm = coreModel._model?.parameters
      if (pm) {
        for (let i = 0; i < pm.count; i++) {
          if (pm.ids[i] === 'qie') pm.values[i] = pm.maximumValues[i]
          if (pm.ids[i] === 'zhengchang') pm.values[i] = pm.minimumValues[i]
        }
      }
    } catch (e) {
      console.warn('[🐧] Failed to set penguin mode:', e)
    }

    emits('modelLoaded')

    // Start idle animation loop
    startIdleAnimationLoop()
  } catch (error) {
    console.error('[Live2D] Failed to load model:', error)
    emits('error', error instanceof Error ? error : new Error(String(error)))
  } finally {
    modelLoading.value = false
    componentState.value = 'mounted'
  }
}

/**
 * 设置模型动作
 * @param motionName 动作名称
 * @param index 动作索引（可选）
 */
async function setMotion(motionName: string, index?: number) {
  if (!model.value) return
  try {
    await model.value.motion(motionName, index, MotionPriority.FORCE)
  } catch (error) {
    console.error('[🐧] 启动动作失败：', motionName, error)
  }
}

/**
 * 设置模型表情
 * @param expressionName 表情名称
 */
async function setExpression(expressionName: string) {
  if (!model.value) {
    console.warn('[🐧] 模型未加载')
    return
  }
  
  // 检查表情管理器是否可用
  const internalModel = model.value.internalModel
  const motionManager = internalModel?.motionManager
  const expressionManager = motionManager?.expressionManager
  
  console.log('[🐧] 表情管理器：', expressionManager ? '存在' : '缺失')
  console.log('[🐧] 表情定义：', expressionManager?.definitions)
  console.log('[🐧] 表情数组长度：', expressionManager?.expressions?.length)
  
  try {
    const result = await model.value.expression(expressionName)
    console.log(`[🐧] 设置表情 ${expressionName} 结果：`, result)
    if (result) {
      console.log(`[🐧] ✅ 表情已设置为：${expressionName}`)
    } else {
      console.warn(`[🐧] ❌ 设置表情失败：${expressionName}`)
    }
  } catch (error) {
    console.error('[🐧] 设置表情错误：', expressionName, error)
  }
}

/**
 * 重置模型表情为默认
 */
async function resetExpression() {
  if (!model.value) {
    console.warn('[🐧] 模型未加载')
    return
  }
  
  try {
    // 获取表情管理器并重置
    const expressionManager = model.value.internalModel?.motionManager?.expressionManager
    if (expressionManager?.resetExpression) {
      expressionManager.resetExpression()
      console.log('[🐧] ✅ 表情已重置为默认')
    } else {
      console.warn('[🐧] 表情管理器重置方法不可用')
    }
  } catch (error) {
    console.error('[🐧] 重置表情错误：', error)
  }
}

const handleResize = useDebounceFn(setScaleAndPosition, 100)

watch([() => props.width, () => props.height], handleResize)
watch(modelSrcRef, () => loadModel(), { immediate: true })
watch(() => props.scale, setScaleAndPosition)

watch(mouthOpenSize, (value) => {
  if (model.value) {
    model.value.internalModel.coreModel.setParameterValueById('ParamMouthOpenY', value)
  }
})

watch(paused, value => value ? pixiApp.value?.stop() : pixiApp.value?.start())

watch(() => props.focusAt, (value) => {
  // Only update eye tracking when idle animation is disabled
  if (model.value && !props.enableIdleAnimation) {
    const coreModel = model.value.internalModel.coreModel
    
    // Eye ball movement
    coreModel.setParameterValueById('ParamEyeBallX', value.x)
    coreModel.setParameterValueById('ParamEyeBallY', value.y)
    
    // Head rotation (scale down from eye movement)
    coreModel.setParameterValueById('ParamAngleX', value.x * 30)
    coreModel.setParameterValueById('ParamAngleY', value.y * 30)
    
    // Body rotation (scale down more)
    coreModel.setParameterValueById('ParamBodyAngleX', value.x * 10)
    coreModel.setParameterValueById('ParamBodyAngleY', value.y * 10)
  }
}, { deep: true })

// Watch for expression changes from WebSocket
watch(() => props.expression, (newExpression, oldExpression) => {
  console.log(`[🐧 Model] Expression changed: ${oldExpression} -> ${newExpression}`)
  if (newExpression && model.value) {
    console.log(`[🐧 Model] Setting expression: ${newExpression}`)
    setExpression(newExpression)
  } else if (newExpression === null && model.value) {
    // Reset to default expression
    console.log('[🐧 Model] Resetting to default expression')
    resetExpression()
  }
})

onUnmounted(() => {
  isUnmounted = true
  stopIdleAnimationLoop()
  // Clean up model on unmount to prevent event propagation errors
  if (model.value && pixiApp.value?.stage) {
    try {
      model.value.eventMode = 'none'
      model.value.removeAllListeners?.()
      pixiApp.value.stage.removeChild(model.value)
      model.value.destroy()
    } catch (e) {
      console.warn('Error cleaning up model on unmount:', e)
    }
    model.value = undefined
  }
})

defineExpose({
  setMotion,
  setExpression,
  resetExpression,
  setMouthOpen: (value: number) => {
    if (model.value) {
      model.value.internalModel.coreModel.setParameterValueById('ParamMouthOpenY', value)
    }
  },
})
</script>

<template>
  <slot />
</template>
