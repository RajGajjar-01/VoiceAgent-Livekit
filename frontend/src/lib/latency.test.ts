import { describe, expect, it } from 'vitest'
import { fmtMs, stageShares } from './latency'

describe('stageShares', () => {
  it('splits the summed stages into percentages', () => {
    const shares = stageShares({ stt: 0.4, eot: 0.6, llm: 0.5, tts: 0.5 })
    expect(shares.map((s) => [s.key, s.pct])).toEqual([
      ['stt', 20],
      ['eot', 30],
      ['llm', 25],
      ['tts', 25],
    ])
  })

  it('returns nothing when no stage reported', () => {
    expect(stageShares({ stt: null, eot: null, llm: null, tts: null })).toEqual([])
  })

  it('treats a missing stage as zero width without breaking the others', () => {
    const shares = stageShares({ stt: null, eot: 1, llm: 1, tts: null })
    expect(shares.map((s) => s.pct)).toEqual([0, 50, 50, 0])
  })
})

describe('fmtMs', () => {
  it('formats seconds as milliseconds and null as a dash', () => {
    expect(fmtMs(1.2345)).toBe('1235ms')
    expect(fmtMs(null)).toBe('-')
  })
})
