import { useEffect, useRef, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import kernelSrc from '@/lib/hairline/kernel.js?raw'
import rail from '@/lib/hairline/rail.js?raw'
import reel from '@/lib/hairline/reel.js?raw'
import tray from '@/lib/hairline/tray.js?raw'
import turn from '@/lib/hairline/turn.js?raw'

// Hairline (@lucasmarkes/hairline) figures: isometric line drawings that answer the pointer.
// The kernel and the figures are vendored unchanged in lib/hairline and evaluated once here;
// each figure ends in a `hairline({ ... })` call, which we capture instead of mounting a bench page.
type Figure = {
  means: string
  range: [number, number, number]
  mount: (
    host: { stage: HTMLElement; svg: SVGElement; read: { textContent: string | null } },
    value: number,
  ) => { destroy: () => void }
}
type Kernel = { inject: (root: Document) => void; mk: (tag: string, attrs: object, parent: Element) => SVGElement }

const SOURCES = { tray, rail, reel, turn }
export type HairlineName = keyof typeof SOURCES

// Deliberate: the vendored kernel and figures are plain scripts that expect globals, so they are evaluated with `new Function`.
/* oxlint-disable typescript/no-implied-eval */
let kernel: Kernel | null = null
const figures = new Map<HairlineName, Figure>()

function load(name: HairlineName): { hl: Kernel; figure: Figure } {
  kernel ??= new Function(`${kernelSrc}\nreturn HL;`)() as Kernel
  const hl = kernel
  hl.inject(document)
  let figure = figures.get(name)
  if (!figure) {
    new Function('HL', 'hairline', SOURCES[name])(hl, (f: Figure) => (figure = f))
    figures.set(name, figure!)
  }
  return { hl, figure: figure! }
}

type Props = {
  name: HairlineName
  /** Draw the object holding nothing, for empty states. */
  empty?: boolean
  /** The ground the plates are filled with: match the surface the figure sits on. */
  plate?: string
  /** Force the dark palette on a surface that is dark in both themes. */
  dark?: boolean
  /** Data for figures that take it: Turn reads seconds per stage, e.g. [0.19, 0.34, 0.62, 0.26]. */
  spans?: number[]
  /** What the read-out shows while nothing is pointed at, in place of the figure's own "rest". */
  restLabel?: string
  className?: string
  readClassName?: string
}

export default function Hairline({ name, empty, plate = 'var(--card)', dark, spans, restLabel, className, readClassName }: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const readRef = useRef<HTMLSpanElement>(null)
  // A string key, so a new array with the same numbers does not remount the figure.
  const spansKey = spans?.map((n) => n.toFixed(3)).join(',') ?? ''

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const { hl, figure } = load(name)
    const svg = hl.mk('svg', { viewBox: '0 0 400 320', 'aria-hidden': 'true' }, stage)
    // The read-out is written straight to the DOM: it follows the pointer, so it never goes through React state.
    let raw: string | null = null
    const read = {
      get textContent() {
        return raw
      },
      set textContent(value: string | null) {
        raw = value == null ? '' : String(value)
        if (readRef.current) readRef.current.textContent = raw === 'rest' && restLabel ? restLabel : raw
      },
    }
    const handle = figure.mount({ stage, svg, read }, figure.range[1])
    if (!read.textContent) read.textContent = 'rest'
    return () => handle.destroy()
  }, [name, empty, spansKey, restLabel])

  const { means } = load(name).figure

  return (
    <div className={cn('relative', className)}>
      <div
        ref={stageRef}
        data-hairline={name}
        data-empty={empty ? '1' : undefined}
        data-spans={spansKey || undefined}
        data-hairline-theme={dark ? 'dark' : undefined}
        role="img"
        aria-label={empty ? `An empty ${name}` : means}
        style={{ '--hairline-plate': plate } as CSSProperties}
      />
      <span
        ref={readRef}
        aria-hidden="true"
        className={cn('pointer-events-none absolute top-2 right-3 font-mono text-[11px] text-muted-foreground', readClassName)}
      />
    </div>
  )
}
