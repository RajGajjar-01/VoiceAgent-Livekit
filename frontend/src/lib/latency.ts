export const STAGES = [
  { key: 'stt', label: 'STT', bar: 'bg-sky-500' },
  { key: 'eot', label: 'EOT', bar: 'bg-amber-500' },
  { key: 'llm', label: 'LLM', bar: 'bg-emerald-500' },
  { key: 'tts', label: 'TTS', bar: 'bg-rose-500' },
] as const

export type StageKey = (typeof STAGES)[number]['key']

export interface LatencySummary {
  replies: number
  avg_total: number | null
  p50_total: number | null
  p95_total: number | null
  stage_avg: Record<StageKey, number | null>
  by_day: { date: string; p50_total: number | null; replies: number }[]
  by_pipeline: {
    llm_model: string | null
    stt_provider: string | null
    tts_provider: string | null
    turn_detector: string | null
    replies: number
    p50_total: number | null
  }[]
}

/** Seconds -> "1235ms"; null -> "-". */
export const fmtMs = (s: number | null | undefined) => (s == null ? '-' : `${Math.round(s * 1000)}ms`)

/** Each stage's percentage of the summed stages (a missing stage counts as 0). Empty when nothing reported. */
export function stageShares(avg: Record<StageKey, number | null>) {
  const sum = STAGES.reduce((acc, st) => acc + (avg[st.key] ?? 0), 0)
  if (sum === 0) return []
  return STAGES.map((st) => ({ ...st, pct: ((avg[st.key] ?? 0) / sum) * 100 }))
}
