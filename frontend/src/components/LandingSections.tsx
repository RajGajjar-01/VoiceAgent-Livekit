import type { ReactNode } from 'react'
import { CalendarClock, CheckSquare, ChevronDown, Clock, Users } from 'lucide-react'
import Hairline from '@/components/Hairline'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { STAGES } from '@/lib/latency'

// Sections below the landing hero and feature cards. They show the product as it runs:
// a call turning into a task or an event, the four timed stages of a reply, and plain answers.

function Band({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <section id={id} className="border-b border-stone-300">
      <div className="mx-auto max-w-7xl border-x border-stone-300 p-4 sm:p-6 md:p-14">{children}</div>
    </section>
  )
}

/* ---------- 1. Example calls ---------- */

type Line = { who: 'you' | 'agent'; text: string }
const CALLS: { key: string; label: string; lines: Line[]; result: ReactNode }[] = [
  {
    key: 'task',
    label: 'Add a task',
    lines: [
      { who: 'you', text: 'Add a task to renew my passport. It should take about twenty minutes.' },
      { who: 'agent', text: 'Done. “Renew passport” is on your list, twenty minutes.' },
    ],
    result: (
      <ResultCard icon={<CheckSquare className="size-4" />} kind="Task saved">
        <p className="font-medium">Renew passport</p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <Badge variant="secondary" className="gap-1">
            <Clock className="size-3" /> 20 min
          </Badge>
          <Badge variant="secondary">Not started</Badge>
        </div>
      </ResultCard>
    ),
  },
  {
    key: 'event',
    label: 'Book a meeting',
    lines: [
      { who: 'you', text: 'Book a call with Priya on Friday at three, and send her an invite.' },
      { who: 'agent', text: 'Friday at 3 PM is free. I booked “Call with Priya” and invited her.' },
    ],
    result: (
      <ResultCard icon={<CalendarClock className="size-4" />} kind="Added to Google Calendar">
        <p className="font-medium">Call with Priya</p>
        <p className="mt-1 text-sm text-muted-foreground">Friday, 3:00 to 3:30 PM</p>
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Users className="size-3.5" /> Invite sent to Priya
        </p>
      </ResultCard>
    ),
  },
  {
    key: 'day',
    label: 'Check your day',
    lines: [
      { who: 'you', text: 'What does Thursday look like?' },
      { who: 'agent', text: 'Two things: design review at 10 and dinner with Sam at 7. The afternoon is open.' },
    ],
    result: (
      <ResultCard icon={<CalendarClock className="size-4" />} kind="Read from your calendar">
        <ul className="flex flex-col gap-2.5 text-sm">
          <li className="flex justify-between gap-4">
            <span className="font-medium">Design review</span>
            <span className="text-muted-foreground tabular-nums">10:00 AM</span>
          </li>
          <li className="flex justify-between gap-4">
            <span className="font-medium">Dinner with Sam</span>
            <span className="text-muted-foreground tabular-nums">7:00 PM</span>
          </li>
        </ul>
      </ResultCard>
    ),
  },
]

function ResultCard({ icon, kind, children }: { icon: ReactNode; kind: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <p className="mb-3 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {icon} {kind}
      </p>
      {children}
    </div>
  )
}

function ExampleCalls() {
  return (
    <Band>
      <h2 className="font-heading text-3xl leading-tight font-semibold sm:text-4xl">From one sentence to done.</h2>
      <p className="mt-4 max-w-xl text-sm text-muted-foreground sm:text-base">
        Speak normally. The assistant picks the right action, does it, and tells you what changed.
      </p>

      <Tabs defaultValue="task" className="mt-8 sm:mt-10">
        <TabsList>
          {CALLS.map((c) => (
            <TabsTrigger key={c.key} value={c.key}>
              {c.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {CALLS.map((c) => (
          <TabsContent
            key={c.key}
            value={c.key}
            className="mt-6 grid gap-6 rounded-2xl bg-stone-100 p-4 animate-in fade-in duration-300 motion-reduce:animate-none sm:p-8 md:grid-cols-[1.3fr_1fr] md:items-center dark:bg-neutral-900"
          >
            <div className="flex flex-col gap-3" aria-label="Example call">
              {c.lines.map((l, i) => (
                <div
                  key={i}
                  className={
                    l.who === 'you'
                      ? 'max-w-[85%] self-end rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground'
                      : 'max-w-[85%] self-start rounded-2xl rounded-bl-md bg-background px-4 py-2.5 text-sm shadow-sm'
                  }
                >
                  {l.text}
                </div>
              ))}
            </div>
            {c.result}
          </TabsContent>
        ))}
      </Tabs>
    </Band>
  )
}

/* ---------- 2. Every reply, timed ---------- */

// An illustrative reply, labelled as an example on the page. The stage colours match the app's latency charts.
const EXAMPLE_MS = { stt: 180, eot: 320, llm: 610, tts: 240 } as const
const PIPELINE = [
  { key: 'stt', name: 'Listen', what: 'Speech to text', with: 'Deepgram, Cartesia or Groq Whisper' },
  { key: 'eot', name: 'Wait', what: 'Decides you have finished', with: 'A local model, or the one LiveKit hosts' },
  { key: 'llm', name: 'Think', what: 'Picks a tool and writes the reply', with: 'Groq, falls back to Cloudflare' },
  { key: 'tts', name: 'Speak', what: 'Reads the reply aloud', with: 'ElevenLabs, Cartesia, Deepgram or Rime' },
] as const

function ReplyTiming() {
  const total = Object.values(EXAMPLE_MS).reduce((a, b) => a + b, 0)
  return (
    <Band id="reply">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
        <div>
          <h2 className="font-heading text-3xl leading-tight font-semibold sm:text-4xl">Every reply is timed.</h2>
          <p className="mt-4 max-w-md text-sm text-muted-foreground sm:text-base">
            Each answer passes through four stages. You can swap any of them before a call, and the dashboard shows which setup replies fastest.
          </p>
          <Hairline name="turn" plate="var(--background)" className="-mb-10 -mt-6 max-w-md sm:mt-4 lg:mb-0" readClassName="hidden" />
        </div>

        <div>
          <div className="rounded-2xl border p-5 sm:p-6">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium">Example reply</span>
              <span className="tabular-nums text-muted-foreground">{(total / 1000).toFixed(2)}s total</span>
            </div>
            <div className="mt-4 flex h-3 overflow-hidden rounded-full" role="img" aria-label="Time spent in each stage">
              {STAGES.map((st) => (
                <div key={st.key} className={st.bar} style={{ width: `${(EXAMPLE_MS[st.key] / total) * 100}%` }} />
              ))}
            </div>
            <ul className="mt-6 divide-y">
              {PIPELINE.map((p) => {
                const bar = STAGES.find((s) => s.key === p.key)!.bar
                return (
                  <li key={p.key} className="grid grid-cols-[auto_1fr_auto] items-start gap-x-3 py-3.5">
                    <span className={`mt-1.5 size-2 rounded-full ${bar}`} aria-hidden />
                    <div>
                      <p className="text-sm font-medium">
                        {p.name} <span className="font-normal text-muted-foreground">· {p.what}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{p.with}</p>
                    </div>
                    <span className="text-sm tabular-nums">{EXAMPLE_MS[p.key]}ms</span>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </div>
    </Band>
  )
}

/* ---------- 3. Questions ---------- */

const FAQ = [
  {
    q: 'What does it need access to?',
    a: 'You sign in with Google. Calendar access lets it read your schedule and book events for you. Tasks and transcripts are stored in this app.',
  },
  {
    q: 'Will it double book me?',
    a: 'No. Before it books, it checks the time against your calendar and tells you if something is already there.',
  },
  {
    q: 'What happens if the AI model is busy?',
    a: 'It switches to the next model in line, so a rate limit does not end your call.',
  },
  {
    q: 'Can I read a call back later?',
    a: 'Yes. Every call is transcribed and saved. Open it from the sidebar to read it, or start a new call to carry on.',
  },
  {
    q: 'Can I change the voice or the model?',
    a: 'Yes. Before a call, open Customize call to choose the speech recognition, turn detection, model and voice.',
  },
]

function Questions() {
  return (
    <Band>
      <div className="grid gap-8 md:grid-cols-[1fr_1.6fr]">
        <h2 className="font-heading text-3xl leading-tight font-semibold sm:text-4xl">Questions</h2>
        <div className="divide-y border-y">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-medium [&::-webkit-details-marker]:hidden">
                {f.q}
                <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <p className="pb-4 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </Band>
  )
}

/* ---------- 4. Closing call to action ---------- */

function Closing({ action }: { action: ReactNode }) {
  return (
    <Band>
      <div className="flex flex-col items-start justify-between gap-6 rounded-xl bg-neutral-900 p-6 sm:p-10 md:flex-row md:items-center">
        <div>
          <h2 className="font-heading text-2xl font-semibold text-white sm:text-3xl">Your next to-do is one sentence away.</h2>
          <p className="mt-2 text-sm text-white/70 sm:text-base">Sign in with Google and start your first call.</p>
        </div>
        {action}
      </div>
    </Band>
  )
}

export default function LandingSections({ action }: { action: ReactNode }) {
  return (
    <>
      <ExampleCalls />
      <ReplyTiming />
      <Questions />
      <Closing action={action} />
    </>
  )
}
