import { Room, RoomEvent, type Participant } from 'livekit-client'
import { toast } from 'sonner'
import { create } from 'zustand'
import { fetchLiveKitOptions, fetchLiveKitToken, type LiveKitOptions } from '@/lib/livekit'

export interface TranscriptEntry {
  id: string
  speaker: 'user' | 'agent'
  text: string
  final: boolean
}

export interface LlmUsage {
  inputTokens: number
  outputTokens: number
  calls: number
}

// One assistant reply. Latencies are seconds, null when a stage didn't report.
export interface TurnMetrics {
  id: number
  total: number | null
  stt: number | null
  // Wait for the end-of-turn decision (is the user really done?).
  eot: number | null
  llm: number | null
  tts: number | null
  inputTokens: number
  outputTokens: number
}

type VoiceStatus = 'idle' | 'connecting' | 'connected' | 'error'

interface VoiceState {
  status: VoiceStatus
  room: Room | null
  muted: boolean
  transcript: TranscriptEntry[]
  agentSpeaking: boolean
  usage: LlmUsage
  // Per-call agent option, read by the worker when the call starts.
  preemptiveGeneration: boolean
  // What the server offers, and the user's pick (null = server default).
  options: LiveKitOptions | null
  llmModel: string | null
  ttsProvider: string | null
  sttProvider: string | null
  turnDetector: string | null
  turns: TurnMetrics[]
  // Raw Deepgram JSON messages for this call (newest last, capped).
  sttRaw: string[]
  error: string | null
}

interface VoiceActions {
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  toggleMute: () => Promise<void>
  setPreemptiveGeneration: (enabled: boolean) => void
  loadOptions: () => Promise<void>
  setLlmModel: (model: string | null) => void
  setTtsProvider: (provider: string | null) => void
  setSttProvider: (provider: string | null) => void
  setTurnDetector: (detector: string | null) => void
}

export const useVoiceStore = create<VoiceState & VoiceActions>((set, get) => ({
  status: 'idle',
  room: null,
  muted: false,
  transcript: [],
  agentSpeaking: false,
  usage: { inputTokens: 0, outputTokens: 0, calls: 0 },
  preemptiveGeneration: true,
  options: null,
  llmModel: null,
  ttsProvider: null,
  sttProvider: null,
  turnDetector: null,
  turns: [],
  sttRaw: [],
  error: null,

  connect: async () => {
    if (get().status === 'connecting' || get().status === 'connected') return
    set({
      status: 'connecting',
      error: null,
      transcript: [],
      usage: { inputTokens: 0, outputTokens: 0, calls: 0 },
      turns: [],
      sttRaw: [],
    })

    try {
      const { token, url } = await fetchLiveKitToken({
        preemptiveGeneration: get().preemptiveGeneration,
        llmModel: get().llmModel,
        ttsProvider: get().ttsProvider,
        sttProvider: get().sttProvider,
        turnDetector: get().turnDetector,
      })
      // disconnect() during the token fetch cancels the call.
      if (get().status !== 'connecting') return
      // Store the room before connecting so disconnect() can abort a call
      // that is still connecting instead of leaking it in the background.
      const room = new Room()
      set({ room })

      room.on(RoomEvent.Disconnected, () => {
        if (get().room === room) set({ status: 'idle', room: null, agentSpeaking: false })
      })

      // STT segments arrive as interim updates that get refined until
      // final=true, all sharing the same id — dedupe by id so the
      // transcript updates a bubble in place instead of appending
      // duplicates for every partial transcription.
      room.on(RoomEvent.TranscriptionReceived, (segments, participant) => {
        const speaker: 'user' | 'agent' = participant?.isLocal ? 'user' : 'agent'
        set((state) => {
          const byId = new Map(state.transcript.map((entry) => [entry.id, entry]))
          for (const seg of segments) {
            byId.set(seg.id, {
              id: seg.id,
              speaker,
              text: seg.text,
              final: seg.final,
            })
          }
          return { transcript: Array.from(byId.values()) }
        })
      })

      room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
        set({ agentSpeaking: speakers.some((p) => !p.isLocal) })
      })

      // The worker runs as a separate LiveKit agent process with no HTTP
      // channel back to the browser, so it reports things like "the LLM
      // rate limit was exhausted" over the room's data channel instead.
      room.on(RoomEvent.DataReceived, (payload, _participant, _kind, topic) => {
        if (topic === 'stt-raw') {
          const raw = new TextDecoder().decode(payload)
          set((state) => ({ sttRaw: [...state.sttRaw, raw].slice(-100) }))
          return
        }
        if (topic === 'llm-usage') {
          try {
            const u = JSON.parse(new TextDecoder().decode(payload)) as {
              input_tokens: number
              output_tokens: number
              calls: number
            }
            set({
              usage: {
                inputTokens: u.input_tokens,
                outputTokens: u.output_tokens,
                calls: u.calls,
              },
            })
          } catch {
            // Malformed payload — keep the last known totals.
          }
          return
        }
        if (topic === 'latency') {
          try {
            const l = JSON.parse(new TextDecoder().decode(payload)) as {
              total: number | null
              stt: number | null
              eot: number | null
              llm: number | null
              tts: number | null
              input_tokens: number
              output_tokens: number
            }
            set((state) => ({
              turns: [
                ...state.turns,
                {
                  id: state.turns.length + 1,
                  total: l.total,
                  stt: l.stt,
                  eot: l.eot,
                  llm: l.llm,
                  tts: l.tts,
                  inputTokens: l.input_tokens,
                  outputTokens: l.output_tokens,
                },
              ],
            }))
          } catch {
            // Malformed payload — skip this reply's metrics.
          }
          return
        }
        if (topic !== 'agent-error') return
        try {
          const { message } = JSON.parse(new TextDecoder().decode(payload)) as {
            message?: string
          }
          if (message) toast.error(message)
        } catch {
          // Malformed payload — nothing sensible to show the user.
        }
      })

      await room.connect(url, token)
      await room.localParticipant.setMicrophoneEnabled(true)
      if (get().room !== room) return

      set({ status: 'connected', muted: false })
    } catch (err) {
      if (get().status !== 'connecting') return
      // e.g. mic permission denied after the room connected — don't leave it open.
      const { room } = get()
      set({
        status: 'error',
        room: null,
        error: err instanceof Error ? err.message : 'Failed to connect',
      })
      await room?.disconnect()
    }
  },

  disconnect: async () => {
    const { room } = get()
    set({ status: 'idle', room: null, muted: false, agentSpeaking: false })
    await room?.disconnect()
  },

  setPreemptiveGeneration: (enabled) => set({ preemptiveGeneration: enabled }),

  loadOptions: async () => {
    try {
      set({ options: await fetchLiveKitOptions() })
    } catch {
      // Selectors just stay hidden; calls still work with server defaults.
    }
  },

  setLlmModel: (model) => set({ llmModel: model }),

  setTtsProvider: (provider) => set({ ttsProvider: provider }),

  setSttProvider: (provider) => set({ sttProvider: provider }),

  setTurnDetector: (detector) => set({ turnDetector: detector }),

  toggleMute: async () => {
    const { room, muted } = get()
    if (!room) return
    await room.localParticipant.setMicrophoneEnabled(muted)
    set({ muted: !muted })
  },
}))
