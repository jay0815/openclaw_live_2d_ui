<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { ref } from 'vue'
import Canvas from './components/Canvas.vue'
import Model from './components/Model.vue'

const containerRef = ref<HTMLDivElement>()
const { width, height } = useElementSize(containerRef)
const componentState = ref<'pending' | 'loading' | 'mounted'>('pending')

// Model source - load from public/model.zip
const modelSrc = '/model/penguin.model3.json'
</script>

<template>
  <div ref="containerRef" class="app-container">
    <Canvas
      :width="width"
      :height="height"
      :resolution="2"
      :state="componentState"
    >
      <template #default="{ app }">
        <Model
          v-model:state="componentState"
          :app="app"
          :model-src="modelSrc"
          :width="width"
          :height="height"
          :scale="1"
          :mouth-open-size="0"
          @model-loaded="() => console.log('[🐧] Model loaded!')"
          @error="(e) => console.error('[🐧] Model error:', e)"
        />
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

html, body, #app {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: transparent;
}

.app-container {
  width: 100%;
  height: 100%;
}
</style>
