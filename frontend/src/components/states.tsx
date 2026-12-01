import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import Hairline, { type HairlineName } from '@/components/Hairline'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// Shared loading / empty / error states, so every data area behaves the same way:
// skeletons shaped like the real rows (and only shown after 200ms, so fast loads never flash),
// empty states that say what belongs there and how to add it, and errors with a retry.

/** Fades content in when it replaces a skeleton. */
export const REVEAL = 'animate-in fade-in duration-300 motion-reduce:animate-none'

/** A skeleton that stays invisible for 200ms, then fades in. */
export function LoadingRows({ rows = 3, variant = 'row' }: { rows?: number; variant?: 'row' | 'item' | 'bubble' }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className="flex flex-col gap-3 animate-in fade-in fill-mode-backwards delay-200 duration-300 motion-reduce:animate-none"
    >
      {Array.from({ length: rows }, (_, i) =>
        variant === 'bubble' ? (
          <Skeleton key={i} className={cn('h-10 rounded-lg', i % 2 ? 'w-2/3 self-end' : 'w-3/4 self-start')} />
        ) : variant === 'item' ? (
          <div key={i} className="flex flex-col gap-1.5 border-b pb-4 last:border-b-0">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ) : (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-4 shrink-0 rounded" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
        ),
      )}
    </div>
  )
}

export function EmptyState({
  figure,
  title,
  hint,
  action,
  className,
}: {
  figure?: HairlineName
  title: string
  hint?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center gap-1 py-4 text-center', REVEAL, className)}>
      {figure && <Hairline name={figure} empty className="-my-3 w-44" readClassName="hidden" />}
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="max-w-xs text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className={cn(
        'flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm',
        REVEAL,
      )}
    >
      <span className="text-destructive">{message}</span>
      {onRetry && (
        <Button variant="outline" size="sm" className="gap-1.5" onClick={onRetry}>
          <RotateCcw className="size-3.5" /> Try again
        </Button>
      )}
    </div>
  )
}
