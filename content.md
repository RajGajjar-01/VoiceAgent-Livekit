# Voice Agent — Presentation Content

---

## Slide 1: Title

**Voice Agent**
A voice assistant you actually talk to

Sign in with Google → hit "Start talking" → manage tasks and calendar, all by voice

---

## Slide 2: The Problem / Idea

- Task and calendar management usually means typing, tapping, switching apps
- What if you could just *talk* to your assistant, like a phone call?
- Goal: a real-time voice agent that manages your to-do list and Google Calendar, with full conversation history

---

## Slide 3: What It Can Do

- **Tasks** — add, complete, edit, delete tasks by voice, each with a status and estimated duration
- **Calendar** — book Google Calendar events, invite people, check your schedule for a day, avoids double-booking automatically
- **Conversations** — every call is transcribed and saved; revisit or continue past conversations from a sidebar
- **Auth** — Google sign-in only, no separate account system

---

## Slide 4: System Architecture

Three deployable pieces:

1. **Frontend** — React + Vite
2. **Backend API** — FastAPI (auth, REST endpoints, mints LiveKit tokens)
3. **Agent Worker** — long-running `livekit-agents` process that joins the call and talks

Supporting infra: Postgres (data), Redis (rate limiting)

External services: Google OAuth/Calendar, LiveKit Cloud (WebRTC + job dispatch), Deepgram (speech-to-text), Groq (primary LLM), Cloudflare Workers AI (fallback LLM), ElevenLabs (text-to-speech)

**Key design point:** the frontend never talks to the voice pipeline directly — it asks the backend for a LiveKit token, then joins the room itself over WebRTC.

---

## Slide 5: Why Split Backend and Worker?

- **Backend** = stateless request/response API
- **Worker** = long-running process holding a live audio connection open for the whole call

Different lifecycles, different scaling needs → separate deployments

---

## Slide 6: Authentication Flow

1. User clicks "Continue with Google"
2. Backend redirects to Google's consent screen (with CSRF `state` check)
3. Google redirects back with an auth code
4. Backend exchanges code for tokens, upserts user, signs its own JWTs
5. Backend sets `access_token` + `refresh_token` as httponly cookies

- Access token expires in 1 hour, silently refreshed on a 401
- Deployment gotcha: cross-subdomain cookies need `COOKIE_SECURE=true`, or browsers won't send them on cross-site calls

---

## Slide 7: What Happens During a Call

1. User clicks "Start talking" → backend mints a token + unique room name
2. Frontend joins the LiveKit room over WebRTC
3. LiveKit dispatches a job to the agent worker
4. Worker creates a conversation record, joins the same room
5. Per turn: audio → Deepgram (speech-to-text) → Groq/Cloudflare LLM (with tool calls) → runs tool against DB → ElevenLabs (text-to-speech) → audio back to user
6. Every turn is saved to Postgres
7. On hangup, conversation is marked ended

---

## Slide 8: Fresh Room Per Conversation

- Every call gets a unique room name: `assistant-{user_id}-{uuid}`
- LiveKit only auto-dispatches a worker to a **newly created** room, not a rejoined one
- Bug this avoided: reusing one room per user meant a new call could silently join a stale room whose previous agent hadn't finished shutting down (~1 min), and never get a fresh agent

---

## Slide 9: LLM Fallback Strategy

- Primary: **Groq** (fast, but tight free-tier token budget)
- Fallback: **Cloudflare Workers AI** (Kimi K2.7), via LiveKit's `FallbackAdapter`
- If Groq rate-limits, requests quietly retry against Cloudflare instead of leaving the user talking to dead air
- Both optional — without Cloudflare configured, a busy Groq quota just means the agent goes quiet until it resets

---

## Slide 10: Agent Tools

The agent's capabilities are exposed as tool calls (`backend/app/agent/tools.py`):

| Tool | What it does |
|---|---|
| `list_tasks` | Reads back tasks with status and duration |
| `create_task` | Adds a task with a duration (agent asks rather than guesses) |
| `edit_task` | Updates a task's title and/or duration |
| `complete_task` | Marks a task done, fuzzy-matched by title |
| `delete_task` | Deletes a task, fuzzy-matched by title |
| `book_calendar_event` | Books a Google Calendar event; checks for duplicate titles and time overlaps |
| `add_event_attendees` | Invites more people to an existing event |
| `list_schedule` | Reads back the schedule for a given day |
| `reschedule_calendar_event` | Moves an event to a new start/end time |
| `delete_calendar_event` | Cancels an existing event |

Fuzzy matching matters because spoken titles rarely transcribe perfectly.

---

## Slide 11: Data Model

- **Users** — Google identity + OAuth tokens
- **Tasks** — belong to a user, have title/status/duration
- **Calendar Events** — belong to a user, mirror Google Calendar event data
- **Conversations** — one per call/room
- **Conversation Messages** — every turn (user + agent), linked to a conversation

Relationships: User → many Tasks, Events, Conversations; Conversation → many Messages

---

## Slide 12: Tech Stack Summary

- **Frontend:** React, Vite
- **Backend:** FastAPI, Postgres, Redis
- **Voice pipeline:** LiveKit (WebRTC + orchestration), Deepgram (STT), Groq / Cloudflare Workers AI (LLM), ElevenLabs (TTS)
- **Auth:** Google OAuth 2.0, JWT (httponly cookies)
- **Deployment:** Railway (frontend, backend, worker as separate services)

---

## Slide 13: Lessons / Highlights

- Splitting API and voice-worker deployments matches their actual lifecycles
- Small details matter at scale: unique room names avoided a hard-to-reproduce stale-agent bug
- LLM fallback keeps a free-tier-dependent voice product usable under rate limits
- Fuzzy matching is necessary wherever voice transcription feeds structured lookups

---

## Slide 14: Demo / Q&A

- Live demo: sign in → start talking → add a task → book an event → check schedule
- Questions?
