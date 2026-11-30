import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  RoomAudioRenderer,
  RoomContext,
  useMultibandTrackVolume,
  useVoiceAssistant,
} from '@livekit/components-react'
import { Brain, Check, ChevronDown, Info, Mic, MicOff, Phone, PhoneOff, SlidersHorizontal, Timer, Volume2, Zap, type LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { fmtMs as fmt, STAGES } from '@/lib/latency'
import { useVoiceStore, type TurnMetrics } from '@/stores/useVoiceStore'

// Select needs a real string; this stands for "let the server decide".
const AUTO = 'auto'

// "deepgram:nova-3" -> "Deepgram · nova-3"; a bare provider id is just capitalized.
function providerLabel(id: string) {
  const [provider, model] = id.split(':')
  const name = provider.charAt(0).toUpperCase() + provider.slice(1)
  return model ? `${name} · ${model}` : name
}

const TURN_LABEL: Record<string, string> = { local: 'Local (CPU)', inference: 'Hosted (LiveKit)' }


const STATUS_LABEL: Record<string, string> = {
  idle: 'Not connected',
  connecting: 'Connecting…',
  connected: 'Connected',
  error: 'Error',
}

export default function VoiceAssistantPage() {
  const {
    status,
    room,
    muted,
    transcript,
    usage,
    turns,
    preemptiveGeneration,
    setPreemptiveGeneration,
    options,
    llmModel,
    setLlmModel,
    ttsProvider,
    setTtsProvider,
    sttProvider,
    setSttProvider,
    turnDetector,
    setTurnDetector,
    loadOptions,
    error,
    connect,
    disconnect,
    toggleMute,
    interrupt,
  } = useVoiceStore()
  const [customizing, setCustomizing] = useState(false)
  const transcriptEndRef = useRef<HTMLDivElement>(null)
  const isActive = status === 'connected' || status === 'connecting'

  const summary = options
    ? [
        llmModel ?? 'Auto',
        providerLabel(sttProvider ?? options.default_stt_provider),
        TURN_LABEL[turnDetector ?? options.default_turn_detector],
        providerLabel(ttsProvider ?? options.default_tts_provider),
      ]
    : []

  useEffect(() => {
    void loadOptions()
  }, [loadOptions])

  // Smooth-scroll when a new bubble appears; just stick to the bottom while a
  // bubble is still growing, so streaming text doesn't make the view jitter.
  const bubbleCount = transcript.length
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [bubbleCount])
  const lastText = transcript.at(-1)?.text
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' })
  }, [lastText])

  // Space = mute/unmute, Esc = stop the agent. Ignored while typing or on a focused control.
  useEffect(() => {
    if (status !== 'connected') return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, select, button, [role="menuitem"], [role="menuitemradio"]')) return
      if (e.code === 'Space') {
        e.preventDefault()
        void toggleMute()
      } else if (e.key === 'Escape') {
        void interrupt()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [status, toggleMute, interrupt])

  useEffect(() => {
    // Leave the room if the user navigates away mid-call rather than
    // leaking a connected LiveKit session in the background.
    return () => {
      void useVoiceStore.getState().disconnect()
    }
  }, [])

  return (
    // Exactly the viewport minus the layout's padding (and mobile header), so only the chat scrolls.
    <div className="relative h-[calc(100dvh-5.5rem)] w-full md:h-[calc(100dvh-4rem)]">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
        {room && <RoomAudioRenderer room={room} />}

        {!isActive ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-8 overflow-y-auto py-6">
            <div className="flex flex-col items-center gap-3 text-center">
              <h1 className="font-heading text-3xl font-semibold tracking-tight">Start a conversation</h1>
              <p className="max-w-sm text-sm text-muted-foreground">
                Ask it to manage your tasks or book a calendar event.
              </p>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}

            <Button
              size="lg"
              className="h-12 gap-2 rounded-full px-8 text-base shadow-lg transition-transform duration-150 ease-out active:scale-[0.97]"
              onClick={() => void connect()}
            >
              <Phone className="size-5" />
              Start talking
            </Button>

            <section className="flex w-full max-w-xl flex-col items-center gap-3">
              <button
                type="button"
                aria-expanded={customizing}
                onClick={() => setCustomizing((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-[color,transform] duration-150 ease-out hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.97]"
              >
                <SlidersHorizontal className="size-4" />
                Customize call
                <ChevronDown
                  className={cn('size-4 transition-transform duration-200 ease-out', customizing && 'rotate-180')}
                />
              </button>

              {!options && <div className="h-7 w-72 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />}
              {!customizing && summary.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {summary.map((label, i) => (
                    <span
                      key={i}
                      className="rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              )}

              {/* grid-rows 0fr -> 1fr animates height without measuring it */}
              <div
                inert={!customizing}
                className={cn(
                  'grid w-full transition-[grid-template-rows,opacity] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
                  customizing ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                )}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="pb-1">
              <div className="divide-y rounded-2xl border bg-card shadow-xs">
                    {options && (
                      <>
                        <SettingRow
                          icon={Brain}
                          label="LLM model"
                          hint="Falls back if rate limited"
                          detail="Auto tries the first model and switches to the next if it is rate limited."
                        >
                          <ChoiceSelect
                            label="LLM model"
                            value={llmModel}
                            onChange={setLlmModel}
                            autoLabel="Auto"
                            choices={options.llm_models}
                          />
                        </SettingRow>
                        <SettingRow icon={Mic} label="Speech recognition" hint="Listens to you">
                          <ChoiceSelect
                            label="Speech recognition"
                            value={sttProvider}
                            onChange={setSttProvider}
                            autoLabel={`Default · ${providerLabel(options.default_stt_provider)}`}
                            choices={options.stt_providers}
                            format={providerLabel}
                          />
                        </SettingRow>
                        <SettingRow
                          icon={Timer}
                          label="Turn detection"
                          hint="Knows when you're done"
                          detail="Decides when you have finished speaking. Local runs on the server CPU; hosted is LiveKit's cloud model."
                        >
                          <ChoiceSelect
                            label="Turn detection"
                            value={turnDetector}
                            onChange={setTurnDetector}
                            autoLabel={`Default · ${TURN_LABEL[options.default_turn_detector]}`}
                            choices={options.turn_detectors}
                            format={(v) => TURN_LABEL[v] ?? v}
                          />
                        </SettingRow>
                        <SettingRow icon={Volume2} label="Voice" hint="How the agent sounds">
                          <ChoiceSelect
                            label="Voice"
                            value={ttsProvider}
                            onChange={setTtsProvider}
                            autoLabel={`Default · ${providerLabel(options.default_tts_provider)}`}
                            choices={options.tts_providers}
                            format={providerLabel}
                          />
                        </SettingRow>
                      </>
                    )}
                    <SettingRow
                      icon={Zap}
                      label="Preemptive generation"
                      hint="Faster replies, more tokens"
                      detail="On: the AI starts replying while it is still deciding whether you are done, so replies come faster. If you keep talking, that attempt is discarded and still uses tokens. Off: one AI call per turn, which saves tokens and rate limit."
                    >
                      <button
                        type="button"
                        role="switch"
                        aria-checked={preemptiveGeneration}
                        aria-label="Preemptive generation"
                        onClick={() => setPreemptiveGeneration(!preemptiveGeneration)}
                        className={cn(
                          'relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                          preemptiveGeneration ? 'bg-primary' : 'bg-input',
                        )}
                      >
                        <span
                          className={cn(
                            'absolute top-0.5 left-0.5 size-5 rounded-full bg-background shadow-sm transition-transform',
                            preemptiveGeneration && 'translate-x-5',
                          )}
                        />
                      </button>
                    </SettingRow>
                  </div>
                    <p className="mt-2 px-1 text-xs text-muted-foreground">Applies to your next call.</p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            {room && (
              <RoomContext.Provider value={room}>
                <AgentStage />
              </RoomContext.Provider>
            )}
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 py-6 [overflow-anchor:none] [mask-image:linear-gradient(to_bottom,transparent,black_20px,black_calc(100%-20px),transparent)]">
              {transcript.length === 0 && (
                <p className="m-auto text-sm text-muted-foreground">Say hello. Your conversation appears here.</p>
              )}
              {transcript.map((entry, i) => {
                const user = entry.speaker === 'user'
                const newSpeaker = transcript[i - 1]?.speaker !== entry.speaker
                return (
                  <div
                    key={entry.id}
                    className={cn(
                      'max-w-[80%] animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out motion-reduce:animate-none',
                      'rounded-2xl px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words',
                      'transition-colors duration-300',
                      newSpeaker && i > 0 && 'mt-3',
                      user
                        ? 'self-end rounded-br-md bg-primary text-primary-foreground'
                        : 'self-start rounded-bl-md bg-foreground/10',
                      // Interim text is slightly dimmer; the transition makes it settle when final.
                      !entry.final && !user && 'opacity-80',
                    )}
                  >
                    <span className={user && !entry.final ? 'caption-interim' : undefined}>
                      <FadeWords text={entry.text} />
                    </span>
                  </div>
                )
              })}
              <div ref={transcriptEndRef} />
            </div>

            <div className="flex justify-center pb-2">
              <div className="flex items-center gap-3 rounded-full border bg-card px-4 py-2 shadow-lg">
                <Badge variant={status === 'connected' ? 'default' : 'secondary'}>{STATUS_LABEL[status]}</Badge>
                {/* Fixed-size slots: nothing here appears or disappears, so the bar keeps its width. */}
                <span
                  className="w-24 text-center text-xs tabular-nums text-muted-foreground"
                  title={`${usage.inputTokens.toLocaleString()} in · ${usage.outputTokens.toLocaleString()} out · ${usage.calls} LLM calls`}
                >
                  {(usage.inputTokens + usage.outputTokens).toLocaleString()} tokens
                </span>
                <div className="h-4 w-px bg-border" />
                {status === 'connected' && (
                  <Button
                    variant="outline"
                    size="icon"
                    className="rounded-full"
                    onClick={() => void toggleMute()}
                    aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                    title={muted ? 'Unmute (Space)' : 'Mute (Space)'}
                  >
                    {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                  </Button>
                )}
                <Button
                  variant="destructive"
                  size="icon"
                  className="rounded-full"
                  onClick={() => void disconnect()}
                  aria-label="End call"
                  title="End call"
                >
                  <PhoneOff className="size-4" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {isActive && <MetricsPanel turns={turns} />}
    </div>
  )
}

const AGENT_STATE_LABEL: Record<string, string> = {
  connecting: 'Waiting for the agent',
  initializing: 'Getting ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
}
// Resting height of each bar: a soft hill, so the idle stage reads as a waveform, not a dotted line.
const REST = [0.3, 0.42, 0.58, 0.78, 1, 0.78, 0.58, 0.42, 0.3].map((p) => 0.2 + p * 0.28)

// Bars follow the agent's real audio while it speaks. Every other state rests on the
// same hill and breathes. Fixed height, transform-only motion, so the layout never shifts.
function AgentStage() {
  const { state, audioTrack } = useVoiceAssistant()
  const bands = useMultibandTrackVolume(audioTrack, { bands: REST.length, updateInterval: 60 })
  const speaking = state === 'speaking'
  const waiting = state === 'connecting' || state === 'initializing'
  return (
    <div className="flex shrink-0 flex-col items-center gap-3 pt-2" aria-live="polite">
      <div className="flex h-14 items-center gap-1.5" aria-hidden>
        {REST.map((rest, i) => (
          <span
            key={i}
            className={cn(
              'h-full w-1.5 rounded-full bg-primary transition-opacity duration-300 ease-out',
              waiting ? 'opacity-25' : 'opacity-100',
              state === 'listening' && 'stage-listening',
              state === 'thinking' && 'stage-thinking',
            )}
            style={{
              ['--rest' as string]: rest,
              animationDelay: `${i * 90}ms`,
              ...(speaking
                ? {
                    transform: `scaleY(${Math.min(1, Math.max(rest, (bands[i] ?? 0) * 2.2))})`,
                    transition: 'transform 120ms cubic-bezier(0.23, 1, 0.32, 1)',
                  }
                : { transform: `scaleY(${rest})` }),
            }}
          />
        ))}
      </div>
      <p className="h-5 text-sm font-medium text-muted-foreground">{AGENT_STATE_LABEL[state] ?? ''}</p>
    </div>
  )
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function MetricsPanel({ turns }: { turns: TurnMetrics[] }) {
  const totals = turns.flatMap((t) => (t.total == null ? [] : [t.total]))
  const avg = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null
  return (
    <aside className="absolute inset-y-0 right-0 hidden w-64 flex-col gap-2 overflow-y-auto border-l py-6 pr-4 pl-4 xl:flex">
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Replies</h2>
      {turns.length === 0 && <p className="text-xs text-muted-foreground">Metrics appear after each reply.</p>}
      {totals.length > 0 && (
        <div className="rounded-lg border bg-card p-2.5 text-xs tabular-nums">
          <div className="flex justify-between font-medium">
            <span>Avg {fmt(avg)}</span>
            <span>p50 {fmt(median(totals))}</span>
          </div>
          <div className="mt-2 flex justify-between text-muted-foreground">
            {STAGES.map((st) => (
              <span key={st.key} className="inline-flex items-center gap-1">
                <span className={cn('size-2 rounded-sm', st.bar)} />
                {st.label}
              </span>
            ))}
          </div>
        </div>
      )}
      {turns.map((t) => {
        const sum = STAGES.reduce((acc, st) => acc + (t[st.key] ?? 0), 0)
        return (
          <div key={t.id} className="rounded-lg border bg-card p-2.5 text-xs tabular-nums">
            <div className="mb-2 flex justify-between font-medium">
              <span>Reply {t.id}</span>
              <span>{fmt(t.total)}</span>
            </div>
            <div className="flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-muted">
              {sum > 0 &&
                STAGES.map((st) => (
                  <span
                    key={st.key}
                    title={`${st.label} ${fmt(t[st.key])}`}
                    className={cn('h-full transition-[width] duration-300 ease-out', st.bar)}
                    style={{ width: `${((t[st.key] ?? 0) / sum) * 100}%` }}
                  />
                ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-muted-foreground">
              {STAGES.map((st) => (
                <span key={st.key} title={st.key === 'eot' ? 'Wait to decide you had finished speaking' : undefined}>
                  {st.label} {fmt(t[st.key])}
                </span>
              ))}
            </div>
            <div className="mt-1.5 text-muted-foreground">
              {(t.inputTokens + t.outputTokens).toLocaleString()} tokens ({t.inputTokens.toLocaleString()} in ·{' '}
              {t.outputTokens.toLocaleString()} out)
            </div>
          </div>
        )
      })}
    </aside>
  )
}

// Each word is keyed by position, so words already on screen keep their node and
// only newly arrived words play the fade-in. Text streams in smoothly, not in jumps.
function FadeWords({ text }: { text: string }) {
  const words = text.split(/(\s+)/)
  return (
    <>
      {words.map((w, i) =>
        w.trim() === '' ? (
          w
        ) : (
          <span key={i} className="animate-in fade-in duration-500 ease-out motion-reduce:animate-none">
            {w}
          </span>
        ),
      )}
    </>
  )
}

function SettingRow({
  icon: Icon,
  label,
  hint,
  detail,
  children,
}: {
  icon: LucideIcon
  label: string
  hint: string
  detail?: string
  children: ReactNode
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-sm font-medium">
          {label}
          {detail && (
            <Tooltip>
              <TooltipTrigger render={<span className="cursor-help" aria-label={`About ${label}`} />}>
                <Info className="size-3.5 text-muted-foreground" />
              </TooltipTrigger>
              <TooltipContent className="max-w-64 py-2">{detail}</TooltipContent>
            </Tooltip>
          )}
        </div>
        <p className="truncate text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  )
}

// A dropdown whose "provider:model" choices open as submenus (Deepgram > nova-3, ...).
// Choices without a colon (LLM models, turn detectors) stay a flat list.
function ChoiceSelect({
  label,
  value,
  onChange,
  autoLabel,
  choices,
  format = (v) => v,
}: {
  label: string
  value: string | null
  onChange: (value: string | null) => void
  autoLabel: string
  choices: string[]
  format?: (value: string) => string
}) {
  const current = value ?? AUTO
  const text = (v: string) => (v === AUTO ? autoLabel : format(v))
  const pick = (v: string) => onChange(v === AUTO ? null : v)

  const flat: string[] = []
  const groups = new Map<string, string[]>()
  for (const c of choices) {
    const [provider, model] = c.split(':')
    if (model === undefined) flat.push(c)
    else groups.set(provider, [...(groups.get(provider) ?? []), model])
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" size="sm" className="w-56 justify-between font-normal" aria-label={label} />}
      >
        <span className="truncate">{text(current)}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuRadioGroup value={current} onValueChange={pick}>
          <DropdownMenuRadioItem value={AUTO}>{autoLabel}</DropdownMenuRadioItem>
          {flat.map((c) => (
            <DropdownMenuRadioItem key={c} value={c}>
              {format(c)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {groups.size > 0 && <DropdownMenuSeparator />}
        {[...groups].map(([provider, models]) => (
          <DropdownMenuSub key={provider}>
            <DropdownMenuSubTrigger>
              {providerLabel(provider)}
              {current.startsWith(`${provider}:`) && <Check className="ml-auto size-4 text-muted-foreground" />}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 w-64">
              <DropdownMenuRadioGroup value={current} onValueChange={pick}>
                {models.map((m) => (
                  <DropdownMenuRadioItem key={m} value={`${provider}:${m}`}>
                    {m}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
