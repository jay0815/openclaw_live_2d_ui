/**
 * 🐧 TTS WebSocket Server (Zhipu GLM-TTS via 302.ai)
 * + OpenClaw Gateway bridge: auto-speak assistant replies
 * 
 * Receives {type: "speak", text: "..."} via WebSocket,
 * calls Zhipu TTS API, returns audio URL for frontend to play.
 * 
 * Also connects to OpenClaw Gateway WS, subscribes to chat events,
 * and auto-speaks assistant replies.
 * 
 * Usage: ZHIPU_TOKEN=xxx node scripts/tts-server.mjs
 * 
 * Env:
 *   ZHIPU_TOKEN       - Required: 302.ai API key
 *   TTS_VOICE         - Voice name (default: luodo)
 *   OPENCLAW_GW_URL   - Gateway WS URL (default: ws://127.0.0.1:18789)
 *   OPENCLAW_GW_TOKEN - Gateway auth token
 *   OPENCLAW_SESSION   - Session key to watch (default: main)
 *   OPENCLAW_AUTO_TTS  - Enable auto-speak for assistant replies (default: true)
 */

import { WebSocketServer, WebSocket } from 'ws'

// ─── Config ───────────────────────────────────────────────────────
const PORT = 3212
const API_TOKEN = process.env.ZHIPU_TOKEN
const DEFAULT_VOICE = process.env.TTS_VOICE || 'luodo'
const TTS_ENDPOINT = 'https://api.302.ai/bigmodel/api/paas/v4/audio/speech?output_format=url'

const GW_URL = process.env.OPENCLAW_GW_URL || 'ws://127.0.0.1:18789'
const GW_TOKEN = process.env.OPENCLAW_GW_TOKEN || ''
const SESSION_KEY = process.env.OPENCLAW_SESSION || 'main'
const AUTO_TTS = (process.env.OPENCLAW_AUTO_TTS ?? 'true') !== 'false'

if (!API_TOKEN) {
  console.error('❌ Missing ZHIPU_TOKEN environment variable')
  process.exit(1)
}

// ─── TTS WebSocket Server (for Live2D frontend) ──────────────────
const wss = new WebSocketServer({ port: PORT, path: '/live2d' })
console.log(`🐧 TTS WebSocket server running on ws://localhost:${PORT}/live2d`)
console.log(`🐧 Voice: ${DEFAULT_VOICE} | Model: glm-tts`)

/** Broadcast a message to ALL connected Live2D clients */
function broadcast(data) {
  const json = JSON.stringify(data)
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(json)
    }
  }
}

let currentAbort = null

/** Core TTS: text → Zhipu API → download audio → broadcast base64 data URI */
async function speakText(text, voice = DEFAULT_VOICE, speed = 1.3) {
  // Cancel any ongoing request
  if (currentAbort) {
    currentAbort.abort()
  }

  const abortController = new AbortController()
  currentAbort = abortController

  console.log(`🐧 Speaking: "${text.slice(0, 80)}${text.length > 80 ? '...' : ''}"`)

  try {
    const resp = await fetch(TTS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'glm-tts',
        input: text,
        voice,
        response_format: 'wav',
        speed,
        volume: 1,
      }),
      signal: abortController.signal,
    })

    if (!resp.ok) {
      const errText = await resp.text().catch(() => 'unknown')
      console.error(`❌ TTS API error ${resp.status}: ${errText}`)
      broadcast({ type: 'tts_error', error: `API ${resp.status}: ${errText}` })
      return
    }

    const result = await resp.json()
    if (abortController.signal.aborted) return

    if (result.url) {
      console.log(`🐧 Audio URL: ${result.url}`)
      // Download the audio and convert to base64 data URI (avoids CORS in Electron)
      const audioResp = await fetch(result.url, { signal: abortController.signal })
      if (!audioResp.ok) {
        broadcast({ type: 'tts_error', error: `Failed to download audio: ${audioResp.status}` })
        return
      }
      const audioBuffer = await audioResp.arrayBuffer()
      const base64 = Buffer.from(audioBuffer).toString('base64')
      const dataUri = `data:audio/wav;base64,${base64}`

      console.log(`🐧 Audio downloaded (${(audioBuffer.byteLength / 1024).toFixed(1)}KB), broadcasting to ${wss.clients.size} clients`)
      broadcast({
        type: 'audio_url',
        url: dataUri,
        format: 'wav',
      })
    } else {
      console.error('❌ Unexpected response:', result)
      broadcast({ type: 'tts_error', error: 'No URL in response' })
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      console.log('🐧 Speech cancelled')
    } else {
      console.error('❌ TTS error:', err.message)
      broadcast({ type: 'tts_error', error: err.message })
    }
  } finally {
    if (currentAbort === abortController) {
      currentAbort = null
    }
  }
}

// ─── Live2D client message handler ───────────────────────────────
wss.on('connection', (ws) => {
  console.log(`🐧 Live2D client connected! (total: ${wss.clients.size})`)

  ws.on('message', async (raw) => {
    let msg
    try {
      msg = JSON.parse(raw.toString())
    } catch {
      return
    }

    // Passthrough: broadcast audio_url/audio_stop/expression directly (for testing)
    if (msg.type === 'audio_url' || msg.type === 'audio_stop' || msg.type === 'expression') {
      console.log(`🐧 Passthrough: ${msg.type}`, msg.name || '')
      broadcast(msg)
      return
    }

    if (msg.type === 'stop') {
      if (currentAbort) {
        currentAbort.abort()
        currentAbort = null
      }
      broadcast({ type: 'audio_stop' })
      return
    }

    if (msg.type === 'speak' && msg.text) {
      await speakText(msg.text, msg.voice || DEFAULT_VOICE, msg.speed || 1.3)
    }
  })

  ws.on('close', () => {
    console.log(`🐧 Live2D client disconnected (remaining: ${wss.clients.size})`)
  })
})

// ─── OpenClaw Gateway Bridge ─────────────────────────────────────

/** Extract text from assistant message (handles both string content and content array) */
function extractAssistantText(message) {
  if (!message || typeof message !== 'object') return null
  
  const role = (typeof message.role === 'string' ? message.role : '').toLowerCase()
  if (role !== 'assistant') return null

  // text field (simple)
  if (typeof message.text === 'string') return message.text.trim()

  // content field — could be string or array of content blocks
  if (typeof message.content === 'string') return message.content.trim()
  
  if (Array.isArray(message.content)) {
    const texts = message.content
      .filter(b => b.type === 'text' && typeof b.text === 'string')
      .map(b => b.text)
    return texts.join('\n').trim() || null
  }

  return null
}

/** Clean text for TTS: remove markdown, code blocks, URLs, etc. */
function cleanForTTS(text) {
  if (!text) return ''
  return text
    // Remove code blocks
    .replace(/```[\s\S]*?```/g, '')
    // Remove inline code
    .replace(/`[^`]+`/g, '')
    // Remove markdown links, keep text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove URLs
    .replace(/https?:\/\/\S+/g, '')
    // Remove markdown headers
    .replace(/^#{1,6}\s+/gm, '')
    // Remove bold/italic markers
    .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
    .replace(/_{1,3}([^_]+)_{1,3}/g, '$1')
    // Remove image syntax
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    // Remove [[tts:...]] directives
    .replace(/\[\[tts:[^\]]*\]\]/g, '')
    .replace(/\[\[\/tts:text\]\]/g, '')
    .replace(/\[\[tts:text\]\]/g, '')
    // Remove [[reply_to...]] tags
    .replace(/\[\[\s*reply_to[^\]]*\]\]/g, '')
    // Remove NO_REPLY
    .replace(/^\s*NO_REPLY\s*$/m, '')
    // Remove HEARTBEAT_OK
    .replace(/^\s*HEARTBEAT_OK\s*$/m, '')
    // Collapse whitespace
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Is this a NO_REPLY or HEARTBEAT message? */
function isSilentReply(text) {
  if (!text) return true
  const t = text.trim()
  return /^\s*NO_REPLY\s*$/.test(t) || /^\s*HEARTBEAT_OK\s*$/.test(t)
}

let gwReqId = 0

function connectToGateway() {
  if (!GW_TOKEN) {
    console.log('🐧 [GW] No OPENCLAW_GW_TOKEN set, skipping Gateway bridge')
    return
  }

  console.log(`🐧 [GW] Connecting to ${GW_URL} (session: ${SESSION_KEY})...`)
  
  let ws
  try {
    ws = new WebSocket(GW_URL)
  } catch (err) {
    console.error(`❌ [GW] Failed to create WebSocket:`, err.message)
    setTimeout(connectToGateway, 5000)
    return
  }

  let connected = false
  let connectSent = false

  function sendRequest(method, params) {
    const id = `tts-bridge-${++gwReqId}`
    const frame = { type: 'req', id, method, params }
    ws.send(JSON.stringify(frame))
    return id
  }

  ws.on('open', () => {
    console.log('🐧 [GW] WebSocket open, waiting for challenge...')
    // Gateway may send a connect.challenge event first, or we can just send connect
    // Wait a bit for challenge, then send connect anyway
    setTimeout(() => {
      if (!connectSent) {
        sendConnect()
      }
    }, 1000)
  })

  function sendConnect() {
    if (connectSent) return
    connectSent = true
    console.log('🐧 [GW] Sending connect...')
    sendRequest('connect', {
      minProtocol: 3,
      maxProtocol: 3,
      client: {
        id: 'gateway-client',
        version: '1.0.0',
        platform: 'node',
        mode: 'backend',
      },
      role: 'operator',
      scopes: ['operator.admin'],
      auth: {
        token: GW_TOKEN,
      },
    })
  }

  ws.on('message', (raw) => {
    let frame
    try {
      frame = JSON.parse(raw.toString())
    } catch {
      return
    }

    // DEBUG: log all incoming frames
    if (frame.type === 'event') {
      console.log(`🐧 [GW] EVENT: ${frame.event} seq=${frame.seq ?? '-'} sessionKey=${frame.payload?.sessionKey ?? '-'}`)
    } else {
      console.log(`🐧 [GW] FRAME: type=${frame.type} ok=${frame.ok} id=${frame.id ?? '-'}`)
    }

    // Handle connect.challenge
    if (frame.type === 'event' && frame.event === 'connect.challenge') {
      console.log('🐧 [GW] Got connect challenge')
      sendConnect()
      return
    }

    // Handle response (for connect ack)
    if (frame.type === 'res') {
      if (frame.ok) {
        if (!connected) {
          connected = true
          console.log('🐧 [GW] ✅ Connected to OpenClaw Gateway!')
          console.log(`🐧 [GW] Auto-TTS: ${AUTO_TTS ? 'ON' : 'OFF'} | Session: ${SESSION_KEY}`)
        }
      } else {
        console.error('❌ [GW] Request failed:', frame.error?.message || 'unknown')
        if (frame.error?.code === 'CONNECT_FAILED' || 
            frame.error?.details?.code === 'AUTH_TOKEN_MISMATCH') {
          console.error('❌ [GW] Auth failed, check OPENCLAW_GW_TOKEN')
        }
      }
      return
    }

    // Handle chat events
    if (frame.type === 'event' && frame.event === 'chat') {
      handleChatEvent(frame.payload)
      return
    }
  })

  function handleChatEvent(payload) {
    if (!payload || !AUTO_TTS) return

    // Match session: "main" matches "agent:main:main", "agent:X:main", etc.
    const sk = payload.sessionKey || ''
    const matchesSession = sk === SESSION_KEY 
      || sk.endsWith(`:${SESSION_KEY}`) 
      || sk === `agent:main:${SESSION_KEY}`
    if (sk && !matchesSession) return

    console.log(`🐧 [GW] Chat event: state=${payload.state} session=${sk}`)

    if (payload.state === 'final') {
      const text = extractAssistantText(payload.message)
      if (!text || isSilentReply(text)) return

      const clean = cleanForTTS(text)
      if (!clean || clean.length < 5) return

      console.log(`🐧 [GW] 🗣️ Auto-speaking assistant reply (${clean.length} chars)`)
      
      // Broadcast the text to Live2D clients (for display)
      broadcast({ type: 'assistant_text', text: clean })
      
      // Speak it!
      speakText(clean)
    }
  }

  ws.on('close', (code, reason) => {
    connected = false
    connectSent = false
    const reasonStr = reason?.toString() || 'unknown'
    console.log(`🐧 [GW] Disconnected (${code}): ${reasonStr}`)
    console.log('🐧 [GW] Reconnecting in 5s...')
    setTimeout(connectToGateway, 5000)
  })

  ws.on('error', (err) => {
    console.error(`❌ [GW] WebSocket error:`, err.message)
  })
}

// Start Gateway bridge
if (AUTO_TTS) {
  connectToGateway()
} else {
  console.log('🐧 Auto-TTS disabled (OPENCLAW_AUTO_TTS=false)')
}
