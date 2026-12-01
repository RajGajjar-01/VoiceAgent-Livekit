import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowDownRight, ArrowUpRight, Mic } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { EmptyState, ErrorState, LoadingRows, REVEAL } from '@/components/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { buildStats, type DashConversation } from '@/lib/dashboard'
import { fmtMs, STAGES, type LatencySummary } from '@/lib/latency'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/useAuthStore'
import { useVoiceStore } from '@/stores/useVoiceStore'

// A data-first overview: headline numbers, where reply time goes, the setup in use,
// every setup compared in a table, then activity over the last two weeks.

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
/** "RAJ GAJJAR" or "raj" -> "Raj". */
const firstNameOf = (name: string | null | undefined) => {
  const first = name?.trim().split(/\s+/)[0]
  return first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : ''
}

function Card({
  title,
  action,
  children,
  className,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-xl border bg-card', REVEAL, className)}>
      <div className="flex min-h-12 items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className="flex flex-1 flex-col p-5">{children}</div>
    </section>
  )
}

const CardLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
    {children}
  </Link>
)

/* ---------- formatting ---------- */

const PROVIDERS: Record<string, string> = {
  deepgram: 'Deepgram',
  elevenlabs: 'ElevenLabs',
  cartesia: 'Cartesia',
  groq: 'Groq',
  rime: 'Rime',
}
/** "elevenlabs:eleven_flash_v2_5" -> "ElevenLabs flash v2.5"; null -> "-". */
function providerName(v: string | null | undefined) {
  if (!v) return '-'
  const [p, model = ''] = v.split(':')
  const m = model
    .replace(/^eleven_/, '')
    .replace(/v(\d)_(\d)/, 'v$1.$2')
    .replace(/_/g, ' ')
  return `${PROVIDERS[p] ?? p}${m ? ` ${m}` : ''}`
}
const modelName = (v: string | null | undefined) => (v ? v.replace(/^[^/]+\//, '') : '-')
const TURN: Record<string, string> = { local: 'Local (CPU)', inference: 'Hosted (LiveKit)' }
const turnName = (v: string | null | undefined) => (v ? (TURN[v] ?? v) : '-')
const secs = (s: number | null | undefined) => (s == null ? '-' : `${s.toFixed(2)}s`)
const STAGE_NAMES: Record<string, string> = { stt: 'Listen', eot: 'Wait', llm: 'Think', tts: 'Speak' }
const STAGE_HINT: Record<string, string> = {
  stt: 'speech to text',
  eot: 'deciding you are done',
  llm: 'model writes the reply',
  tts: 'first audio out',
}


/* ---------- page ---------- */

export default function DashboardPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const { connect, loadOptions, options, llmModel, sttProvider, ttsProvider, turnDetector, preemptiveGeneration } = useVoiceStore()
  const [conversations, setConversations] = useState<DashConversation[]>([])
  const [latency, setLatency] = useState<LatencySummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    if (!options) void loadOptions()
  }, [options, loadOptions])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [conv, lat] = await Promise.allSettled([
        api.get<{ data: DashConversation[] }>('/conversations'),
        api.get<{ data: LatencySummary }>('/conversations/metrics/summary'),
      ])
      if (cancelled) return
      if (conv.status === 'fulfilled') setConversations(conv.value.data.data)
      if (lat.status === 'fulfilled') setLatency(lat.value.data.data)
      if (conv.status === 'rejected' && lat.status === 'rejected') setError('Could not load your activity.')
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [attempt])

  const s = useMemo(() => buildStats([], [], conversations, now), [conversations, now])
  const busy = loading
  const firstName = firstNameOf(user?.name)

  // The setup the next call will use: the user's picks, else the server defaults.
  const current = {
    llm: llmModel,
    stt: sttProvider ?? options?.default_stt_provider ?? null,
    turn: turnDetector ?? options?.default_turn_detector ?? null,
    tts: ttsProvider ?? options?.default_tts_provider ?? null,
  }

  function startConversation() {
    void navigate('/voice')
    void connect()
  }

  const stats = [
    { label: 'Typical reply', value: secs(latency?.replies ? latency.p50_total : null), hint: 'from when you stop talking' },
    { label: 'Slowest 1 in 20', value: secs(latency?.replies ? latency.p95_total : null), hint: `${latency?.replies ?? 0} replies timed` },
    {
      label: 'Calls this week',
      value: String(s.conversationsThisWeek),
      delta: s.conversationsDelta,
    },
    {
      label: 'Talk time',
      value: s.talkMinutes < 60 ? `${s.talkMinutes}m` : `${(s.talkMinutes / 60).toFixed(1)}h`,
      hint: 'all calls',
    },
  ]

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            {greeting(new Date(now).getHours())}
            {firstName ? `, ${firstName}` : ''}.
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">How your assistant has been performing.</p>
        </div>
        <Button size="lg" className="gap-2 active:scale-[0.98]" onClick={startConversation}>
          <Mic className="size-4" /> Start talking
        </Button>
      </header>

      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            setError(null)
            setLoading(true)
            setAttempt((n) => n + 1)
          }}
        />
      )}

      <div className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card lg:grid-cols-4">
        {stats.map((k, i) => (
          <div
            key={k.label}
            className={cn('flex flex-col gap-1 p-5', i % 2 && 'border-l', i > 1 && 'border-t lg:border-t-0', i === 2 && 'lg:border-l')}
          >
            <span className="text-xs text-muted-foreground">{k.label}</span>
            {busy ? (
              <Skeleton className="mt-1 h-8 w-20" />
            ) : (
              <div className={REVEAL}>
                <span className="font-heading text-3xl font-semibold tabular-nums">{k.value}</span>
                <p className="mt-0.5 flex items-center text-xs text-muted-foreground">
                  {k.delta !== undefined ? (
                    k.delta === 0 ? (
                      'same as last week'
                    ) : (
                      <>
                        {k.delta > 0 ? <ArrowUpRight className="size-3.5 text-brand" /> : <ArrowDownRight className="size-3.5" />}
                        {Math.abs(k.delta)} vs last week
                      </>
                    )
                  ) : (
                    k.hint
                  )}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card title="Where reply time goes" className="lg:col-span-7">
          {busy ? (
            <LoadingRows rows={3} variant="item" />
          ) : !latency || latency.replies === 0 ? (
            <EmptyState className="flex-1 justify-center" title="No replies timed yet" hint="Every reply on a call is timed in four stages. Start a call to see yours." />
          ) : (
            <Breakdown data={latency} />
          )}
        </Card>

        <Card title="Current setup" className="lg:col-span-5" action={<CardLink to="/voice">Change setup</CardLink>}>
          <dl className="divide-y text-sm">
            {[
              { k: 'LLM model', v: current.llm ? modelName(current.llm) : 'Auto', d: !current.llm && 'falls back if rate limited' },
              { k: 'Speech to text', v: providerName(current.stt), d: !sttProvider && 'default' },
              { k: 'Turn detection', v: turnName(current.turn), d: !turnDetector && 'default' },
              { k: 'Text to speech', v: providerName(current.tts), d: !ttsProvider && 'default' },
              { k: 'Preemptive generation', v: preemptiveGeneration ? 'On' : 'Off', d: preemptiveGeneration && 'faster, more tokens' },
            ].map((row) => (
              <div key={row.k} className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                <dt className="text-muted-foreground">{row.k}</dt>
                <dd className="text-right">
                  <span className="font-medium">{row.v}</span>
                  {row.d && <span className="ml-2 text-xs text-muted-foreground">{row.d}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card
          title="Setups compared"
          className="lg:col-span-12"
          action={<span className="text-xs text-muted-foreground">typical reply per setup, fastest first</span>}
        >
          {busy ? <LoadingRows rows={3} /> : <SetupsTable rows={latency?.by_pipeline ?? []} current={current} />}
        </Card>

        <Card title="Last 14 days" className="lg:col-span-12">
          {busy ? <Skeleton className="h-56 w-full" /> : <Trends activity={s.activity} latency={latency} />}
        </Card>
      </div>
    </div>
  )
}

/* ---------- where reply time goes ---------- */

function Breakdown({ data }: { data: LatencySummary }) {
  const total = STAGES.reduce((sum, st) => sum + (data.stage_avg[st.key] ?? 0), 0) || 1
  const slowest = STAGES.reduce((a, b) => ((data.stage_avg[b.key] ?? 0) > (data.stage_avg[a.key] ?? 0) ? b : a))
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{STAGE_NAMES[slowest.key]}</span> takes the longest, about{' '}
        {Math.round(((data.stage_avg[slowest.key] ?? 0) / total) * 100)}% of each reply.
      </p>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Average time per stage">
        {STAGES.map((st) => (
          <span key={st.key} className={st.bar} style={{ flexGrow: data.stage_avg[st.key] ?? 0 }} />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {STAGES.map((st) => (
          <li key={st.key}>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className={cn('size-2 rounded-full', st.bar)} />
              {STAGE_NAMES[st.key]}
            </span>
            <p className="mt-1 font-heading text-xl font-semibold tabular-nums">{fmtMs(data.stage_avg[st.key])}</p>
            <p className="text-xs text-muted-foreground">
              {Math.round(((data.stage_avg[st.key] ?? 0) / total) * 100)}%, {STAGE_HINT[st.key]}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}

/* ---------- setups compared ---------- */

type Current = { llm: string | null; stt: string | null; turn: string | null; tts: string | null }

function SetupsTable({ rows, current }: { rows: LatencySummary['by_pipeline']; current: Current }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        className="py-2"
        title="No setups timed yet"
        hint="Each call records which model, speech recognition, turn detection and voice it used, and how fast it replied."
      />
    )
  }
  const ranked = [...rows].sort((a, b) => (a.p50_total ?? Infinity) - (b.p50_total ?? Infinity))
  const slowest = Math.max(...ranked.map((r) => r.p50_total ?? 0)) || 1
  const inUse = (p: (typeof rows)[number]) =>
    p.stt_provider === current.stt &&
    p.tts_provider === current.tts &&
    p.turn_detector === current.turn &&
    (current.llm == null || p.llm_model === current.llm)
  return (
    <div className="-mx-5 -mb-5 overflow-x-auto">
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-5">LLM model</TableHead>
            <TableHead>Speech to text</TableHead>
            <TableHead>Turn detection</TableHead>
            <TableHead>Text to speech</TableHead>
            <TableHead className="w-48">Typical reply</TableHead>
            <TableHead className="pr-5 text-right">Replies</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ranked.map((p, i) => (
            <TableRow key={i}>
              <TableCell className="pl-5">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{modelName(p.llm_model)}</span>
                  {i === 0 && ranked.length > 1 && <Badge className="bg-brand/15 text-foreground hover:bg-brand/15">Fastest</Badge>}
                  {inUse(p) && <Badge variant="outline">In use</Badge>}
                </div>
              </TableCell>
              <TableCell>{providerName(p.stt_provider)}</TableCell>
              <TableCell>{turnName(p.turn_detector)}</TableCell>
              <TableCell>{providerName(p.tts_provider)}</TableCell>
              <TableCell>
                <div className="flex items-center gap-3">
                  <span className="w-12 font-medium tabular-nums">{secs(p.p50_total)}</span>
                  <span
                    className={cn('h-1.5 rounded-full', i === 0 ? 'bg-brand' : 'bg-muted-foreground/30')}
                    style={{ width: `${((p.p50_total ?? 0) / slowest) * 6}rem` }}
                  />
                </div>
              </TableCell>
              <TableCell className="pr-5 text-right tabular-nums text-muted-foreground">{p.replies}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/* ---------- trends ---------- */

function Trends({
  activity,
  latency,
}: {
  activity: { label: string; minutes: number; conversations: number }[]
  latency: LatencySummary | null
}) {
  const days = (latency?.by_day ?? []).map((d) => ({
    label: new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    p50: d.p50_total == null ? null : Math.round(d.p50_total * 1000),
    replies: d.replies,
  }))
  return (
    <Tabs defaultValue="talk" className="flex-1">
      <TabsList>
        <TabsTrigger value="talk">Talk time</TabsTrigger>
        <TabsTrigger value="reply">Reply time</TabsTrigger>
      </TabsList>
      <TabsContent value="talk" className={cn('mt-4', REVEAL)}>
        {activity.every((d) => d.minutes === 0) ? (
          <EmptyState className="h-[220px] justify-center" title="No calls in the last 14 days" hint="Talk time per day shows up here once you start a call." />
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={activity} margin={{ left: -20, right: 8, top: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={24} />
              <YAxis {...axisProps} allowDecimals={false} unit="m" />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: 'var(--muted)' }}
                formatter={(v, _n, item) => [`${String(v)} min, ${item.payload.conversations} calls`, 'Talk time']}
              />
              <Bar dataKey="minutes" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </TabsContent>
      <TabsContent value="reply" className={cn('mt-4', REVEAL)}>
        {days.length === 0 ? (
          <EmptyState className="h-[220px] justify-center" title="No reply times yet" hint="Daily typical reply times appear after your first call." />
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={days} margin={{ left: -8, right: 8, top: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={24} />
              <YAxis {...axisProps} unit="ms" domain={['dataMin - 100', 'dataMax + 100']} />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ stroke: 'var(--border)' }}
                formatter={(v, _n, item) => [`${String(v)}ms over ${item.payload.replies} replies`, 'Typical reply']}
              />
              <Line type="monotone" dataKey="p50" stroke="var(--chart-1)" strokeWidth={2} dot={{ r: 2.5 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </TabsContent>
    </Tabs>
  )
}
