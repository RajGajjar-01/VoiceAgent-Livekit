import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowDownRight, ArrowUpRight, CalendarClock, Mic, MessageSquareText } from 'lucide-react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/api'
import { fmtMs, stageShares, type LatencySummary } from '@/lib/latency'
import { cn } from '@/lib/utils'
import { buildStats, type DashConversation, type DashEvent } from '@/lib/dashboard'
import { formatDateTime, formatDuration } from '@/lib/utils'
import { useAuthStore } from '@/stores/useAuthStore'
import { useTaskStore } from '@/stores/useTaskStore'
import { useVoiceStore } from '@/stores/useVoiceStore'

const tooltipStyle = {
  background: 'var(--popover)',
  border: '1px solid var(--border)',
  borderRadius: 12,
  color: 'var(--popover-foreground)',
  fontSize: 12,
  boxShadow: '0 8px 24px -12px oklch(0 0 0 / 0.25)',
}
const axisProps = { tickLine: false, axisLine: false, tick: { fontSize: 11, fill: 'var(--muted-foreground)' } }

function greeting(hour: number) {
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function Panel({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border bg-card p-5 animate-in fade-in slide-in-from-bottom-2 duration-500 ${className}`}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}

export default function DashboardPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const connect = useVoiceStore((s) => s.connect)
  const { tasks, list: listTasks, loading: tasksLoading } = useTaskStore()
  const [events, setEvents] = useState<DashEvent[]>([])
  const [conversations, setConversations] = useState<DashConversation[]>([])
  const [latency, setLatency] = useState<LatencySummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    void listTasks()
    let cancelled = false
    void (async () => {
      // Calendar can fail independently (e.g. revoked Google scope); don't let it blank the page.
      const [ev, conv, lat] = await Promise.allSettled([
        api.get<{ data: DashEvent[] }>('/calendar/events'),
        api.get<{ data: DashConversation[] }>('/conversations'),
        api.get<{ data: LatencySummary }>('/conversations/metrics/summary'),
      ])
      if (cancelled) return
      if (ev.status === 'fulfilled') setEvents(ev.value.data.data)
      if (conv.status === 'fulfilled') setConversations(conv.value.data.data)
      if (lat.status === 'fulfilled') setLatency(lat.value.data.data)
      if (ev.status === 'rejected' && conv.status === 'rejected') setError('Could not load your activity.')
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [listTasks])

  const s = useMemo(() => buildStats(tasks, events, conversations, now), [tasks, events, conversations, now])
  const busy = loading || tasksLoading
  const firstName = user?.name?.split(' ')[0]

  function startConversation() {
    void navigate('/voice')
    void connect()
  }

  const kpis = [
    {
      label: 'Conversations this week',
      value: s.conversationsThisWeek,
      delta: s.conversationsDelta,
    },
    { label: 'Total talk time', value: s.talkMinutes < 60 ? `${s.talkMinutes}m` : `${(s.talkMinutes / 60).toFixed(1)}h` },
    { label: 'Tasks completed', value: `${s.tasksCompleted}/${s.tasksTotal}` },
    { label: 'Events in the next 7 days', value: s.upcomingThisWeek },
  ]

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
            {greeting(new Date(now).getHours())}
            {firstName ? `, ${firstName}` : ''}.
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Here is what your assistant has been up to.</p>
        </div>
        <Button size="lg" className="gap-2 active:scale-[0.98]" onClick={startConversation}>
          <Mic className="size-4" /> Start talking
        </Button>
      </header>

      {error && <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>}

      <div className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card lg:grid-cols-4">
        {kpis.map((k, i) => (
          <div
            key={k.label}
            className={`flex flex-col gap-2 p-5 ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l' : ''}`}
          >
            <span className="text-xs text-muted-foreground">{k.label}</span>
            {busy ? (
              <Skeleton className="h-8 w-16" />
            ) : (
              <div className="flex items-baseline gap-2">
                <span className="font-heading text-3xl font-semibold tabular-nums">{k.value}</span>
                {k.delta !== undefined && k.delta !== 0 && (
                  <span className="flex items-center text-xs font-medium text-muted-foreground">
                    {k.delta > 0 ? <ArrowUpRight className="size-3.5 text-brand" /> : <ArrowDownRight className="size-3.5" />}
                    {Math.abs(k.delta)} vs last week
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Talk time, last 14 days" className="lg:col-span-2">
          {busy ? (
            <Skeleton className="h-60 w-full" />
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={s.activity} margin={{ left: -20, right: 8, top: 4 }}>
                <defs>
                  <linearGradient id="talkFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={24} />
                <YAxis {...axisProps} allowDecimals={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  cursor={{ stroke: 'var(--border)' }}
                  formatter={(v, name) => [name === 'minutes' ? `${String(v)} min` : v, name === 'minutes' ? 'Talk time' : 'Conversations']}
                />
                <Area type="monotone" dataKey="minutes" stroke="var(--chart-1)" strokeWidth={2} fill="url(#talkFill)" />
                <Area type="monotone" dataKey="conversations" stroke="var(--chart-3)" strokeWidth={1.5} strokeDasharray="4 4" fill="none" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel title="Tasks">
          {busy ? (
            <Skeleton className="h-60 w-full" />
          ) : s.tasksTotal === 0 ? (
            <EmptyState text="No tasks yet. Try saying “add a task to call the dentist”." />
          ) : (
            <div className="flex flex-col items-center gap-4">
              <div className="relative h-44 w-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={s.taskStatus} dataKey="value" innerRadius={58} outerRadius={80} paddingAngle={3} stroke="none">
                      {s.taskStatus.map((d) => (
                        <Cell key={d.name} fill={d.fill} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-heading text-2xl font-semibold tabular-nums">
                    {Math.round((s.tasksCompleted / s.tasksTotal) * 100)}%
                  </span>
                  <span className="text-xs text-muted-foreground">done</span>
                </div>
              </div>
              <ul className="grid w-full grid-cols-3 gap-2 text-center">
                {s.taskStatus.map((d) => (
                  <li key={d.name} className="flex flex-col items-center gap-1">
                    <span className="h-1 w-6 rounded-full" style={{ background: d.fill }} />
                    <span className="text-sm font-medium tabular-nums">{d.value}</span>
                    <span className="text-[11px] text-muted-foreground">{d.name}</span>
                  </li>
                ))}
              </ul>
              <Link to="/tasks" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Manage tasks
              </Link>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Reply latency">
        {busy ? (
          <Skeleton className="h-40 w-full" />
        ) : !latency || latency.replies === 0 ? (
          <EmptyState text="No replies recorded yet. Start a conversation to see latency here." />
        ) : (
          <LatencyPanel data={latency} />
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Panel title="Up next" className="lg:col-span-3">
          {busy ? (
            <ListSkeleton />
          ) : s.upcoming.length === 0 ? (
            <EmptyState text="Nothing scheduled. Ask the assistant to book a meeting." />
          ) : (
            <div className="grid gap-6 md:grid-cols-[1fr_180px]">
              <ul className="flex flex-col gap-1">
                {s.upcoming.map((e) => (
                  <li key={e.id} className="flex items-start gap-3 rounded-lg p-2 transition-colors hover:bg-muted">
                    <CalendarClock className="mt-0.5 size-4 shrink-0 text-brand" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{e.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(e.start_time)}
                        {e.attendees.length > 0 && `, ${e.attendees.length} guest${e.attendees.length > 1 ? 's' : ''}`}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={s.weekLoad} margin={{ left: -28, right: 0, top: 4 }}>
                  <XAxis dataKey="label" {...axisProps} interval={0} tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                  <YAxis {...axisProps} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--muted)' }} />
                  <Bar dataKey="events" name="Events" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Recent conversations" className="lg:col-span-2">
          {busy ? (
            <ListSkeleton />
          ) : s.recent.length === 0 ? (
            <EmptyState text="Your first conversation will show up here." />
          ) : (
            <ul className="flex flex-col gap-1">
              {s.recent.map((c) => (
                <li key={c.id}>
                  <Link
                    to={`/conversations/${c.id}`}
                    className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted"
                  >
                    <MessageSquareText className="size-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 truncate text-sm">{formatDateTime(c.started_at)}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {c.ended_at ? formatDuration(c.started_at, c.ended_at) : 'In progress'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}

function LatencyPanel({ data }: { data: LatencySummary }) {
  const shares = stageShares(data.stage_avg)
  const stats = [
    { label: 'Average', value: data.avg_total },
    { label: 'p50', value: data.p50_total },
    { label: 'p95', value: data.p95_total },
  ]
  const days = data.by_day.map((d) => ({
    label: new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    p50: d.p50_total == null ? null : Math.round(d.p50_total * 1000),
  }))
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 md:grid-cols-[auto_1fr] md:items-center">
        <dl className="flex gap-8">
          {stats.map((st) => (
            <div key={st.label}>
              <dt className="text-xs text-muted-foreground">{st.label}</dt>
              <dd className="font-heading text-2xl font-semibold tabular-nums">{fmtMs(st.value)}</dd>
            </div>
          ))}
          <div>
            <dt className="text-xs text-muted-foreground">Replies</dt>
            <dd className="font-heading text-2xl font-semibold tabular-nums">{data.replies}</dd>
          </div>
        </dl>
        <div>
          <p className="mb-2 text-xs text-muted-foreground">Where the time goes, on average</p>
          <div className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-muted">
            {shares.map((st) => (
              <span
                key={st.key}
                className={cn('h-full', st.bar)}
                style={{ width: `${st.pct}%` }}
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-muted-foreground">
            {shares.map((st) => (
              <span key={st.key} className="inline-flex items-center gap-1.5">
                <span className={cn('size-2 rounded-sm', st.bar)} />
                {st.label} {fmtMs(data.stage_avg[st.key])}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs text-muted-foreground">Median reply time by day</p>
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={days} margin={{ left: -12, right: 8, top: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={24} />
            <YAxis {...axisProps} unit="ms" />
            <Tooltip
              contentStyle={tooltipStyle}
              cursor={{ stroke: 'var(--border)' }}
              formatter={(v) => [`${String(v)}ms`, 'p50']}
            />
            <Area type="monotone" dataKey="p50" stroke="var(--chart-1)" strokeWidth={2} fill="var(--chart-1)" fillOpacity={0.12} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div>
        <p className="mb-2 text-xs text-muted-foreground">By setup, fastest first</p>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>LLM</TableHead>
                <TableHead>Speech</TableHead>
                <TableHead>Voice</TableHead>
                <TableHead>Turn detection</TableHead>
                <TableHead className="text-right">Median</TableHead>
                <TableHead className="text-right">Replies</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...data.by_pipeline]
                .sort((a, b) => (a.p50_total ?? Infinity) - (b.p50_total ?? Infinity))
                .map((p, i) => (
                  <TableRow key={i}>
                    <TableCell className="whitespace-normal break-all">{p.llm_model ?? '-'}</TableCell>
                    <TableCell className="whitespace-normal break-all">{p.stt_provider ?? '-'}</TableCell>
                    <TableCell className="whitespace-normal break-all">{p.tts_provider ?? '-'}</TableCell>
                    <TableCell>{p.turn_detector ?? '-'}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{fmtMs(p.p50_total)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{p.replies}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  )
}

function EmptyState({ text }: { text: string }) {
  return <p className="flex h-40 items-center justify-center px-6 text-center text-sm text-muted-foreground">{text}</p>
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )
}
