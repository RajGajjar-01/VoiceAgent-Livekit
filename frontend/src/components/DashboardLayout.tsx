import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import AppSidebar from '@/components/AppSidebar'
import ThemeToggle from '@/components/ThemeToggle'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'

export default function DashboardLayout() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(true)
  // The call screen wants room for the chat: shrink the sidebar to its icon strip (never hide it).
  useEffect(() => {
    if (pathname === '/voice') setOpen(false)
  }, [pathname])

  return (
    <SidebarProvider open={open} onOpenChange={setOpen}>
      <AppSidebar />
      <SidebarInset className="bg-muted/40">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur md:hidden">
          <SidebarTrigger />
          <span className="font-heading text-sm font-semibold">Voice Agent</span>
          <ThemeToggle className="ml-auto" />
        </header>
        <div className="flex flex-1 flex-col p-4 md:p-8">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
