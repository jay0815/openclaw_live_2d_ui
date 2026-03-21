/**
 * useOpenClawWebSocket - OpenClaw WebSocket 连接
 * 
 * 负责与 OpenClaw Gateway 通信，处理：
 * - 嘴巴同步（mouth、audio）
 * - 音频播放（audio_url）
 * - 表情控制（expression）
 * - TTS 错误（tts_error）
 */
import { onUnmounted, ref, watch } from 'vue'
import { useAudioPlayer } from './useAudioPlayer'

export interface Live2DMessage {
  type: 'mouth' | 'audio' | 'expression' | 'audio_url' | 'audio_chunk' | 'audio_stop' | 'tts_error'
  value?: number
  amplitude?: number
  name?: string
  url?: string
  format?: string
  data?: string
  sequence?: number
  done?: boolean
  error?: string
}

export function useOpenClawWebSocket(url = 'ws://localhost:3212/live2d', expressionDuration = 4000) {
  // ========== 嘴巴同步 ==========
  const mouthOpenSize = ref(0)
  const targetMouthOpen = ref(0)

  // ========== 连接状态 ==========
  const connected = ref(false)

  // ========== 表情控制 ==========
  const expression = ref<string | null>(null)

  // ========== 音频播放器 ==========
  const { amplitude, isPlaying, playUrl, stop: stopAudio } = useAudioPlayer()

  // ========== WebSocket ==========
  let ws: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let animFrameId: number | null = null
  let expressionTimer: ReturnType<typeof setTimeout> | null = null

  // ========== 嘴巴动画参数 ==========
  const LERP_SPEED_OPEN = 0.35
  const LERP_SPEED_CLOSE = 0.15

  /**
   * 线性插值
   */
  function lerp(current: number, target: number, speed: number): number {
    const diff = target - current
    if (Math.abs(diff) < 0.005) return target
    return current + diff * speed
  }

  /**
   * 嘴巴动画循环
   */
  function animateLoop() {
    const speed = targetMouthOpen.value > mouthOpenSize.value ? LERP_SPEED_OPEN : LERP_SPEED_CLOSE
    mouthOpenSize.value = lerp(mouthOpenSize.value, targetMouthOpen.value, speed)
    animFrameId = requestAnimationFrame(animateLoop)
  }

  // 音频播放时驱动嘴巴
  watch(amplitude, (amp) => {
    if (isPlaying.value) {
      targetMouthOpen.value = Math.pow(amp, 0.7)
    }
  })

  // 音频停止时闭嘴
  watch(isPlaying, (playing) => {
    if (!playing) {
      targetMouthOpen.value = 0
    }
  })

  /**
   * 连接 WebSocket
   */
  function connect() {
    if (ws) {
      try { ws.close() } catch {}
    }

    try {
      ws = new WebSocket(url)
    } catch {
      scheduleReconnect()
      return
    }

    ws.onopen = () => {
      connected.value = true
      console.log('[🐧 WS] 已连接到 OpenClaw')
    }

    ws.onclose = () => {
      connected.value = false
      console.log('[🐧 WS] 已断开连接')
      scheduleReconnect()
    }

    ws.onerror = () => {
      connected.value = false
    }

    ws.onmessage = (event) => {
      try {
        const msg: Live2DMessage = JSON.parse(event.data)
        console.log('[🐧 WS] 收到消息：', msg)

        switch (msg.type) {
          case 'mouth':
            if (typeof msg.value === 'number' && !isPlaying.value) {
              targetMouthOpen.value = Math.max(0, Math.min(1, msg.value))
            }
            break
          case 'audio':
            if (typeof msg.amplitude === 'number' && !isPlaying.value) {
              const amp = Math.max(0, Math.min(1, msg.amplitude))
              targetMouthOpen.value = Math.pow(amp, 0.7)
            }
            break
          case 'audio_url':
            // 智谱 TTS 返回的音频 URL
            if (msg.url) {
              playUrl(msg.url)
            }
            break
          case 'audio_stop':
            stopAudio()
            break
          case 'expression':
            if (msg.name) {
              console.log('[🐧 WS] 收到表情：', msg.name)
              expression.value = msg.name
              
              // 自动恢复默认表情
              if (expressionTimer) {
                clearTimeout(expressionTimer)
              }
              expressionTimer = setTimeout(() => {
                console.log('[🐧 WS] 自动恢复默认表情')
                expression.value = null
              }, expressionDuration)
            }
            break
          case 'tts_error':
            console.error('[🐧 TTS] 错误：', msg.error)
            break
        }
      } catch (e) {
        console.error('[🐧 WS] 解析消息失败：', e)
      }
    }
  }

  /**
   * 安排重连
   */
  function scheduleReconnect() {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(connect, 3000)
  }

  /**
   * 发送语音请求
   * @param text 文本内容
   * @param voice 声音名称（可选）
   */
  function speak(text: string, voice?: string) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      stopAudio()
      ws.send(JSON.stringify({ type: 'speak', text, voice }))
    }
  }

  /**
   * 停止当前语音
   */
  function stopSpeech() {
    stopAudio()
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'stop' }))
    }
  }

  /**
   * 断开连接并清理
   */
  function disconnect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (expressionTimer) {
      clearTimeout(expressionTimer)
      expressionTimer = null
    }
    if (ws) {
      try { ws.close() } catch {}
      ws = null
    }
    if (animFrameId) {
      cancelAnimationFrame(animFrameId)
      animFrameId = null
    }
    connected.value = false
  }

  // 启动动画循环
  animFrameId = requestAnimationFrame(animateLoop)
  connect()

  // 组件卸载时断开
  onUnmounted(disconnect)

  return {
    mouthOpenSize,
    connected,
    expression,
    isPlaying,
    speak,
    stopSpeech,
    connect,
    disconnect,
  }
}
