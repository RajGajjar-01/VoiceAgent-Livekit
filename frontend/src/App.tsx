import { lazy, Suspense, useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import { ThemeProvider } from 'next-themes'
import { Toaster } from '@/components/ui/sonner'
import ProtectedRoute from '@/components/ProtectedRoute'
import LandingPage from '@/pages/Landing'
import NotFoundPage from '@/pages/NotFound'

// Everything behind login (incl. livekit-client) is split out of the landing bundle.
const DashboardLayout = lazy(() => import('@/components/DashboardLayout'))
const DashboardPage = lazy(() => import('@/pages/Dashboard'))
const TasksPage = lazy(() => import('@/pages/Tasks'))
const EventsPage = lazy(() => import('@/pages/Events'))
const ConversationTranscriptPage = lazy(() => import('@/pages/ConversationTranscript'))
const VoiceAssistantPage = lazy(() => import('@/pages/VoiceAssistant'))
import { useAuthStore } from '@/stores/useAuthStore'

export default function App() {
  const initialize = useAuthStore((s) => s.initialize)
  const { pathname } = useLocation()

  useEffect(() => {
    void initialize()
  }, [initialize])

  return (
    // Landing page is designed light-only; dark mode applies inside the app.
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      forcedTheme={pathname === '/' ? 'light' : undefined}
    >
      <Toaster richColors closeButton position="top-right" />
      <Suspense>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/voice" element={<VoiceAssistantPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/conversations/:conversationId" element={<ConversationTranscriptPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      </Suspense>
    </ThemeProvider>
  )
}
