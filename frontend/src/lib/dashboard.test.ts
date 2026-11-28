import { describe, expect, it } from 'vitest'
import { buildStats } from './dashboard'

describe('buildStats', () => {
  it('aggregates tasks, events and conversations relative to now', () => {
    const now = new Date(2026, 10, 29, 12).getTime()
    const at = (daysAgo: number, mins = 0) => new Date(now - daysAgo * 86_400_000 + mins * 60_000).toISOString()

    const s = buildStats(
      [{ status: 'completed' }, { status: 'completed' }, { status: 'in_progress' }, { status: 'not_started' }],
      [
        { id: 'a', title: 'Past', start_time: at(1), end_time: at(1, 30), html_link: null, attendees: [] },
        { id: 'b', title: 'Soon', start_time: at(-1), end_time: at(-1, 30), html_link: null, attendees: [] },
        { id: 'c', title: 'Far', start_time: at(-20), end_time: at(-20, 30), html_link: null, attendees: [] },
      ],
      [
        { id: '1', started_at: at(0, -10), ended_at: at(0) }, // today, 10 min
        { id: '2', started_at: at(2), ended_at: at(2, 5) }, // this week, 5 min
        { id: '3', started_at: at(9), ended_at: null }, // last week, still open
      ],
      now,
    )

    expect(s.conversationsThisWeek).toBe(2)
    expect(s.conversationsDelta).toBe(1)
    expect(s.talkMinutes).toBe(15)
    expect(s.tasksCompleted).toBe(2)
    expect(s.tasksTotal).toBe(4)
    expect(s.upcoming.map((e) => e.id)).toEqual(['b', 'c'])
    expect(s.upcomingThisWeek).toBe(1)
    expect(s.activity).toHaveLength(14)
    expect(s.activity.at(-1)).toMatchObject({ conversations: 1, minutes: 10 })
    expect(s.recent[0].id).toBe('1')
  })
})
