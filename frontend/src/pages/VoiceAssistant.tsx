import { useEffect, useRef, type ReactNode } from 'react'
import { RoomAudioRenderer } from '@livekit/components-react'
import { Info, Mic, MicOff, Phone, PhoneOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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

const fmt = (s: number | null | undefined) => (s == null ? '–' : `${Math.round(s * 1000)}ms`)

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
    agentSpeaking,
    usage,
    turns,
    sttRaw,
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
  } = useVoiceStore()
  const transcriptEndRef = useRef<HTMLDivElement>(null)
  const isActive = status === 'connected' || status === 'connecting'

  useEffect(() => {
    void loadOptions()
  }, [loadOptions])

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [transcript])

  useEffect(() => {
    // Leave the room if the user navigates away mid-call rather than
    // leaking a connected LiveKit session in the background.
    return () => {
      void useVoiceStore.getState().disconnect()
    }
  }, [])

  return (
    <div className="relative h-full w-full">
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col">
        {room && <RoomAudioRenderer room={room} />}

        {!isActive ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
            <div className="flex flex-col items-center gap-2">
              <h1 className="font-heading text-2xl font-semibold tracking-tight">Start a conversation</h1>
              <p className="max-w-xs text-sm text-muted-foreground">
                Ask it to manage your tasks or book a calendar event.
              </p>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}

            <button
              type="button"
              onClick={() => void connect()}
              className="flex size-20 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 hover:bg-primary/90 active:scale-95"
              aria-label="Start talking"
            >
              <Phone className="size-7" />
            </button>
            <span className="text-sm font-medium text-muted-foreground">Start talking</span>

            <div className="w-full max-w-sm divide-y rounded-xl border bg-card text-left shadow-xs">
              {options && (
                <>
                  <SettingRow label="LLM model" hint="Auto tries the first model and falls back if it is rate limited.">
                    <ChoiceSelect
                      label="LLM model"
                      value={llmModel}
                      onChange={setLlmModel}
                      autoLabel="Auto (with fallbacks)"
                      choices={options.llm_models}
                    />
                  </SettingRow>
                  <SettingRow label="Speech recognition" hint="Speech-to-text model that listens to you.">
                    <ChoiceSelect
                      label="Speech recognition"
                      value={sttProvider}
                      onChange={setSttProvider}
                      autoLabel={`Default (${providerLabel(options.default_stt_provider)})`}
                      choices={options.stt_providers}
                      format={providerLabel}
                    />
                  </SettingRow>
                  <SettingRow label="Turn detection" hint="Decides when you are done speaking. Local runs on the server CPU; hosted is LiveKit's cloud model.">
                    <ChoiceSelect
                      label="Turn detection"
                      value={turnDetector}
                      onChange={setTurnDetector}
                      autoLabel={`Default (${TURN_LABEL[options.default_turn_detector]})`}
                      choices={options.turn_detectors}
                      format={(v) => TURN_LABEL[v] ?? v}
                    />
                  </SettingRow>
                  <SettingRow label="Voice" hint="Text-to-speech voice for the agent.">
                    <ChoiceSelect
                      label="Voice"
                      value={ttsProvider}
                      onChange={setTtsProvider}
                      autoLabel={`Default (${providerLabel(options.default_tts_provider)})`}
                      choices={options.tts_providers}
                      format={providerLabel}
                    />
                  </SettingRow>
                </>
              )}
              <SettingRow
                label={
                  <Tooltip>
                    <TooltipTrigger render={<span className="inline-flex cursor-help items-center gap-1" />}>
                      Preemptive generation
                      <Info className="size-3.5 text-muted-foreground" />
                    </TooltipTrigger>
                    <TooltipContent className="max-w-64 flex-col items-start gap-1 py-2">
                      <span className="font-medium">Start answering before you finish</span>
                      <span>
                        On: the AI starts replying while it is still deciding whether you are done, so replies come
                        faster. If you keep talking, that attempt is discarded and still uses tokens.
                      </span>
                      <span>Off: one AI call per turn, which saves tokens and rate limit.</span>
                    </TooltipContent>
                  </Tooltip>
                }
                hint="Faster replies, but can use more tokens."
              >
                <button
                  type="button"
                  role="switch"
                  aria-checked={preemptiveGeneration}
                  aria-label="Preemptive generation"
                  onClick={() => setPreemptiveGeneration(!preemptiveGeneration)}
                  className={cn(
                    'relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    preemptiveGeneration ? 'bg-primary' : 'bg-input',
                  )}
                >
                  <span
                    className={cn(
                      'absolute top-0.5 left-0.5 size-4 rounded-full bg-background shadow-sm transition-transform',
                      preemptiveGeneration && 'translate-x-4',
                    )}
                  />
                </button>
              </SettingRow>
            </div>
            <p className="-mt-3 text-xs text-muted-foreground">Applies to your next call.</p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-4">
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto">
              {transcript.map((entry) => (
                <div
                  key={entry.id}
                  className={`max-w-[80%] animate-in slide-in-from-bottom-1 fade-in duration-300 rounded-lg px-3 py-2 text-sm ${
                    entry.speaker === 'user' ? 'self-end bg-primary text-primary-foreground' : 'self-start bg-muted'
                  } ${entry.final ? '' : 'opacity-60'}`}
                >
                  {entry.text}
                </div>
              ))}
              <div ref={transcriptEndRef} />
            </div>

            <div className="flex justify-center pb-2">
              <div className="flex items-center gap-3 rounded-full border bg-card px-4 py-2 shadow-lg">
                <Badge variant={status === 'connected' ? 'default' : 'secondary'}>{STATUS_LABEL[status]}</Badge>
                {usage.calls > 0 && (
                  <span
                    className="text-xs tabular-nums text-muted-foreground"
                    title={`${usage.inputTokens.toLocaleString()} in · ${usage.outputTokens.toLocaleString()} out · ${usage.calls} LLM calls`}
                  >
                    {(usage.inputTokens + usage.outputTokens).toLocaleString()} tokens
                  </span>
                )}
                {agentSpeaking && <span className="text-xs text-muted-foreground">Agent is speaking…</span>}
                <div className="h-4 w-px bg-border" />
                {status === 'connected' && (
                  <Button
                    variant="outline"
                    size="icon"
                    className="rounded-full"
                    onClick={() => void toggleMute()}
                    aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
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
                >
                  <PhoneOff className="size-4" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {isActive && <MetricsPanel turns={turns} />}
      {isActive && <SttRawPanel messages={sttRaw} />}
    </div>
  )
}

function MetricsPanel({ turns }: { turns: TurnMetrics[] }) {
  return (
    <aside className="absolute inset-y-0 right-0 hidden w-64 flex-col gap-2 overflow-y-auto border-l pl-4 xl:flex">
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Replies</h2>
      {turns.length === 0 && <p className="text-xs text-muted-foreground">Metrics appear after each reply.</p>}
      {turns.map((t) => (
        <div key={t.id} className="rounded-md border bg-card p-2 text-xs tabular-nums">
          <div className="mb-1 flex justify-between font-medium">
            <span>Reply {t.id}</span>
            <span>{fmt(t.total)}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-muted-foreground">
            <span>STT {fmt(t.stt)}</span>
            <span title="Wait to decide you had finished speaking">EOT {fmt(t.eot)}</span>
            <span>LLM {fmt(t.llm)}</span>
            <span>TTS {fmt(t.tts)}</span>
          </div>
          <div className="mt-1 text-muted-foreground">
            {(t.inputTokens + t.outputTokens).toLocaleString()} tokens ({t.inputTokens.toLocaleString()} in ·{' '}
            {t.outputTokens.toLocaleString()} out)
          </div>
        </div>
      ))}
    </aside>
  )
}

function SttRawPanel({ messages }: { messages: string[] }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])
  return (
    <aside className="absolute inset-y-0 left-0 hidden w-72 flex-col gap-2 overflow-y-auto border-r pr-4 xl:flex">
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Deepgram raw (STT)</h2>
      {messages.length === 0 && <p className="text-xs text-muted-foreground">Speak to see raw messages.</p>}
      {messages.map((m, i) => (
        <pre key={i} className="whitespace-pre-wrap break-all rounded-md border bg-card p-2 text-[10px]">
          {JSON.stringify(JSON.parse(m), null, 1)}
        </pre>
      ))}
      <div ref={end} />
    </aside>
  )
}

function SettingRow({ label, hint, children }: { label: ReactNode; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  )
}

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
  const text = (v: string) => (v === AUTO ? autoLabel : format(v))
  return (
    <Select value={value ?? AUTO} onValueChange={(v) => onChange(v === AUTO ? null : v)}>
      <SelectTrigger size="sm" className="w-52" aria-label={label}>
        <SelectValue>{(v: string) => text(v)}</SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end" className="w-auto min-w-52">
        {[AUTO, ...choices].map((c) => (
          <SelectItem key={c} value={c}>
            {text(c)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
