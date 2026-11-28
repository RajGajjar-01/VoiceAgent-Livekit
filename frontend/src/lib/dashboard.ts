export interface DashTask {
  status: 'not_started' | 'in_progress' | 'completed'
}
export interface DashEvent {
  id: string
  title: string
  start_time: string
  end_time: string
  html_link: string | null
  attendees: string[]
}
export interface DashConversation {
  id: string
  started_at: string
  ended_at: string | null
}

const DAY = 86_400_000
const dayKey = (t: number) => new Date(t).toDateString()
const minutesOf = (c: DashConversation) =>
  c.ended_at ? Math.max(0, (new Date(c.ended_at).getTime() - new Date(c.started_at).getTime()) / 60_000) : 0

export function buildStats(tasks: DashTask[], events: DashEvent[], conversations: DashConversation[], now: number) {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0)
  const weekAgo = now - 7 * DAY
  const started = conversations.map((c) => ({ c, t: new Date(c.started_at).getTime() }))

  const thisWeek = started.filter(({ t }) => t >= weekAgo)
  const lastWeek = started.filter(({ t }) => t >= weekAgo - 7 * DAY && t < weekAgo)

  // Last 14 days, oldest first. Keyed by local calendar day.
  const activity = Array.from({ length: 14 }, (_, i) => {
    const day = startOfToday - (13 - i) * DAY
    const inDay = started.filter(({ t }) => dayKey(t) === dayKey(day))
    return {
      label: new Date(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      conversations: inDay.length,
      minutes: Math.round(inDay.reduce((sum, { c }) => sum + minutesOf(c), 0)),
    }
  })

  const upcoming = events
    .filter((e) => new Date(e.start_time).getTime() >= now)
    .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())

  // Next 7 days, today first.
  const weekLoad = Array.from({ length: 7 }, (_, i) => {
    const day = startOfToday + i * DAY
    return {
      label: i === 0 ? 'Today' : new Date(day).toLocaleDateString(undefined, { weekday: 'short' }),
      events: upcoming.filter((e) => dayKey(new Date(e.start_time).getTime()) === dayKey(day)).length,
    }
  })

  const count = (s: DashTask['status']) => tasks.filter((t) => t.status === s).length

  return {
    conversationsThisWeek: thisWeek.length,
    conversationsDelta: thisWeek.length - lastWeek.length,
    talkMinutes: Math.round(conversations.reduce((sum, c) => sum + minutesOf(c), 0)),
    tasksCompleted: count('completed'),
    tasksTotal: tasks.length,
    taskStatus: [
      { name: 'Completed', value: count('completed'), fill: 'var(--chart-1)' },
      { name: 'In progress', value: count('in_progress'), fill: 'var(--chart-2)' },
      { name: 'Not started', value: count('not_started'), fill: 'var(--chart-4)' },
    ],
    upcomingThisWeek: weekLoad.reduce((sum, d) => sum + d.events, 0),
    upcoming: upcoming.slice(0, 4),
    weekLoad,
    activity,
    recent: [...conversations]
      .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())
      .slice(0, 5),
  }
}
