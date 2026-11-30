import { api } from '@/lib/api'

export interface LiveKitTokenResponse {
  token: string
  url: string
  room: string
}

export interface LiveKitOptions {
  llm_models: string[]
  tts_providers: string[]
  default_tts_provider: string
  stt_providers: string[]
  default_stt_provider: string
  turn_detectors: string[]
  default_turn_detector: string
}

export interface CallChoices {
  preemptiveGeneration?: boolean
  // null/undefined -> server default (the LLM chain order / TTS_PROVIDER).
  llmModel?: string | null
  ttsProvider?: string | null
  sttProvider?: string | null
  turnDetector?: string | null
}

export async function fetchLiveKitToken(choices: CallChoices = {}): Promise<LiveKitTokenResponse> {
  const res = await api.post<{ data: LiveKitTokenResponse }>('/livekit/token', null, {
    params: {
      preemptive_generation: choices.preemptiveGeneration ?? true,
      llm_model: choices.llmModel ?? undefined,
      tts_provider: choices.ttsProvider ?? undefined,
      stt_provider: choices.sttProvider ?? undefined,
      turn_detector: choices.turnDetector ?? undefined,
    },
  })
  return res.data.data
}

export async function fetchLiveKitOptions(): Promise<LiveKitOptions> {
  const res = await api.get<{ data: LiveKitOptions }>('/livekit/options')
  return res.data.data
}
