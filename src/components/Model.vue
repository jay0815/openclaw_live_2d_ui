<script setup lang="ts">
import type { Application } from '@pixi/app'
import type { PixiLive2DInternalModel } from '../live2d'

import { until, useDebounceFn } from '@vueuse/core'
import { Live2DFactory, Live2DModel, MotionPriority } from 'pixi-live2d-display/cubism4'
import { computed, onUnmounted, ref, shallowRef, toRef, watch } from 'vue'

import {
  useLive2DMotionManagerUpdate,
  useMotionUpdatePluginAutoEyeBlink,
  useMotionUpdatePluginIdleDisable,
} from '../live2d'

const props = withDefaults(defineProps<{
  modelSrc?: string
  app?: Application
  mouthOpenSize?: number
  width: number
  height: number
  paused?: boolean
  focusAt?: { x: number, y: number }
  scale?: number
}>(), {
  mouthOpenSize: 0,
  paused: false,
  focusAt: () => ({ x: 0, y: 0 }),
  scale: 1,
})

const emits = defineEmits<{
  (e: 'modelLoaded'): void
  (e: 'error', error: Error): void
}>()

const componentState = defineModel<'pending' | 'loading' | 'mounted'>('state', { default: 'pending' })

const modelSrcRef = toRef(() => props.modelSrc)
const modelLoading = ref(false)
let isUnmounted = false

const pixiApp = toRef(() => props.app)
const paused = toRef(() => props.paused)
const focusAt = toRef(() => props.focusAt)
const model = shallowRef<Live2DModel<PixiLive2DInternalModel>>()
const initialModelWidth = ref<number>(0)
const initialModelHeight = ref<number>(0)
const mouthOpenSize = computed(() => Math.max(0, Math.min(1, props.mouthOpenSize)))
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

const live2dIdleAnimationEnabled = ref(true)
const live2dAutoBlinkEnabled = ref(true)
const live2dForceAutoBlinkEnabled = ref(false)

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

async function loadModel() {
  if (modelLoading.value) return
  modelLoading.value = true
  componentState.value = 'loading'

  if (!pixiApp.value?.stage) {
    try {
      await until(() => !!pixiApp.value?.stage).toBeTruthy({ timeout: 1500 })
    } catch {
      modelLoading.value = false
      componentState.value = 'mounted'
      return
    }
  }

  // Remove old model
  if (model.value && pixiApp.value?.stage) {
    try {
      pixiApp.value.stage.removeChild(model.value)
      model.value.destroy()
    } catch (e) {
      console.warn('Error removing old model:', e)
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
  } catch (error) {
    console.error('[Live2D] Failed to load model:', error)
    emits('error', error instanceof Error ? error : new Error(String(error)))
  } finally {
    modelLoading.value = false
    componentState.value = 'mounted'
  }
}

async function setMotion(motionName: string, index?: number) {
  if (!model.value) return
  try {
    await model.value.motion(motionName, index, MotionPriority.FORCE)
  } catch (error) {
    console.error('Failed to start motion:', motionName, error)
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

watch(focusAt, (value) => {
  if (model.value) model.value.focus(value.x, value.y)
})

onUnmounted(() => {
  isUnmounted = true
})

defineExpose({
  setMotion,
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
