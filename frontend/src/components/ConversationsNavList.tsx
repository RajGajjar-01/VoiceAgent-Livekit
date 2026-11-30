import { useEffect, useState } from 'react'
import { Loader2, MessageSquare, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '@/components/ui/sidebar'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import { useVoiceStore } from '@/stores/useVoiceStore'

interface Conversation {
  id: string
  room: string
  started_at: string
  ended_at: string | null
}

const dayKey = (d: Date) => d.toDateString()

// "Today" / "Yesterday" / "Nov 30" — the list arrives newest first, so groups stay in order.
function dayLabel(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (dayKey(d) === dayKey(now)) return 'Today'
  if (dayKey(d) === dayKey(yesterday)) return 'Yesterday'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

function duration(c: { started_at: string; ended_at: string | null }) {
  if (!c.ended_at) return null
  const secs = Math.round((new Date(c.ended_at).getTime() - new Date(c.started_at).getTime()) / 1000)
  if (secs < 60) return `${Math.max(secs, 1)}s`
  return `${Math.round(secs / 60)}m`
}

export default function ConversationsNavList() {
  const { conversationId } = useParams()
  const navigate = useNavigate()
  const status = useVoiceStore((s) => s.status)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    // Refetch whenever a call starts or ends, not just on mount — the
    // sidebar stays mounted across route navigation, so the initial fetch
    // alone would leave the list stale for the rest of the session.
    if (status === 'connecting') return
    let cancelled = false
    void (async () => {
      try {
        const res = await api.get<{ data: Conversation[] }>('/conversations')
        if (!cancelled) setConversations(res.data.data)
      } catch {
        // sidebar recents are non-critical; fail silently rather than blocking nav
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [status])

  const handleDeleteClick = (e: React.MouseEvent, conv: Conversation) => {
    e.preventDefault()
    e.stopPropagation()
    setDeleteTarget(conv)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await api.delete(`/conversations/${deleteTarget.id}`)
      setConversations((prev) => prev.filter((c) => c.id !== deleteTarget.id))
      // If the user was viewing the deleted conversation, send them back to the app
      if (conversationId === deleteTarget.id) {
        void navigate('/voice')
      }
      setDeleteTarget(null)
    } catch {
      // fail silently – list remains unchanged
    } finally {
      setDeleting(false)
    }
  }

  const byDay = new Map<string, Conversation[]>()
  for (const c of conversations) {
    const label = dayLabel(c.started_at)
    byDay.set(label, [...(byDay.get(label) ?? []), c])
  }
  const groups = [...byDay]

  return (
    <>
      <div className="group-data-[collapsible=icon]:hidden">
        {loading && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuSkeleton />
                <SidebarMenuSkeleton />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        {!loading && conversations.length === 0 && (
          <p className="px-4 py-2 text-xs text-sidebar-foreground/60">No conversations yet.</p>
        )}
        {!loading &&
          groups.map(([label, items]) => (
            <SidebarGroup key={label} className="py-1">
              <SidebarGroupLabel>{label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {items.map((c) => (
                    <SidebarMenuItem key={c.id}>
                      <SidebarMenuButton
                        isActive={conversationId === c.id}
                        size="sm"
                        render={<Link to={`/conversations/${c.id}`} />}
                      >
                        <MessageSquare className="text-sidebar-foreground/50" />
                        <span className="tabular-nums">{timeLabel(c.started_at)}</span>
                        {duration(c) && (
                          <span className="ml-auto text-xs tabular-nums text-sidebar-foreground/50 group-hover/menu-item:hidden">
                            {duration(c)}
                          </span>
                        )}
                      </SidebarMenuButton>

                      {/* Trash icon — visible only on row hover */}
                      <SidebarMenuAction
                        showOnHover
                        onClick={(e) => handleDeleteClick(e, c)}
                        aria-label="Delete conversation"
                        title="Delete conversation"
                        className="text-sidebar-foreground/50 hover:text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-3.5" />
                      </SidebarMenuAction>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
      </div>

      {/* Shadcn confirmation dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null) }}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive">
                <Trash2 className="size-4" />
              </span>
              <DialogTitle>Delete Conversation</DialogTitle>
            </div>
            <DialogDescription>
              This will permanently delete the conversation from{' '}
              <span className="font-medium text-foreground">
                {deleteTarget ? formatDateTime(deleteTarget.started_at) : ''}
              </span>
              . This action cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={handleConfirmDelete}
            >
              {deleting && (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" />
              )}
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
