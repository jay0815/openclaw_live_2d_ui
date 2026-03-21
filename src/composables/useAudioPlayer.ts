/**
 * useAudioPlayer - 音频播放器
 * 
 * 从 URL 播放音频，并提取实时振幅用于口型同步。
 * 使用 fetch + decodeAudioData + AudioBufferSourceNode 避免 CORS 问题
 * （MediaElementSource 会被跨域音频污染 AnalyserNode）。
 */
import { ref, onUnmounted } from 'vue'

export function useAudioPlayer() {
  const amplitude = ref(0)
  const isPlaying = ref(false)

  let audioContext: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let currentSource: AudioBufferSourceNode | null = null
  let animFrameId: number | null = null

  /**
   * 确保音频上下文已初始化
   */
  function ensureContext() {
    if (!audioContext) {
      audioContext = new AudioContext()
      analyser = audioContext.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.4
      analyser.connect(audioContext.destination)
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume()
    }
    return { ctx: audioContext, analyser: analyser! }
  }

  /**
   * 启动振幅检测循环
   */
  function startAmplitudeLoop() {
    if (animFrameId) return
    const an = analyser!
    const dataArray = new Uint8Array(an.fftSize)

    function tick() {
      if (!analyser) {
        amplitude.value = 0
        animFrameId = null
        return
      }
      analyser.getByteTimeDomainData(dataArray)
      let sum = 0
      for (let i = 0; i < dataArray.length; i++) {
        const v = (dataArray[i] - 128) / 128
        sum += v * v
      }
      const rms = Math.sqrt(sum / dataArray.length)
      amplitude.value = Math.min(1, rms * 3)
      animFrameId = requestAnimationFrame(tick)
    }
    animFrameId = requestAnimationFrame(tick)
  }

  /**
   * 停止振幅检测循环
   */
  function stopAmplitudeLoop() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId)
      animFrameId = null
    }
    amplitude.value = 0
  }

  /**
   * 从 URL 播放音频（避免 CORS AnalyserNode 问题）
   * @param url 音频 URL
   */
  async function playUrl(url: string) {
    const { ctx, analyser: an } = ensureContext()

    // 停止当前播放
    stop()

    try {
      // 获取音频数据
      const resp = await fetch(url)
      if (!resp.ok) {
        console.warn(`[🐧 音频] 获取失败：${resp.status}`)
        return
      }
      const arrayBuffer = await resp.arrayBuffer()

      // 解码音频数据
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer)

      // 创建源节点并连接
      const source = ctx.createBufferSource()
      source.buffer = audioBuffer
      source.connect(an)

      source.onended = () => {
        if (currentSource === source) {
          currentSource = null
          isPlaying.value = false
          stopAmplitudeLoop()
        }
      }

      currentSource = source
      source.start(0)
      isPlaying.value = true
      startAmplitudeLoop()

      console.log(`[🐧 音频] 播放 ${(arrayBuffer.byteLength / 1024).toFixed(1)}KB，时长 ${audioBuffer.duration.toFixed(1)}s`)
    } catch (e) {
      console.warn('[🐧 音频] 播放失败：', e)
      isPlaying.value = false
    }
  }

  /**
   * 立即停止播放
   */
  function stop() {
    if (currentSource) {
      try { currentSource.stop() } catch {}
      try { currentSource.disconnect() } catch {}
      currentSource = null
    }
    isPlaying.value = false
    stopAmplitudeLoop()
  }

  // 组件卸载时清理
  onUnmounted(() => {
    stop()
    if (audioContext) {
      audioContext.close()
      audioContext = null
      analyser = null
    }
  })

  return {
    amplitude,
    isPlaying,
    playUrl,
    stop,
  }
}
