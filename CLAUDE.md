# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm install        # .npmrc sets legacy-peer-deps=true
npm run dev        # http://localhost:3000
npm run build
npm run start      # serve the production build
npx tsc --noEmit   # type check
```

There is no linter and no test framework configured, so there is no lint or single-test command. Verify changes with the type check, a build, and the running app.

## Overview

Web client for MARKET TOLL live-stream shopping: Next.js 16 App Router, React 19 with the React Compiler enabled, Tailwind v4 (theme and shared utility classes such as `padding-x` and `blue-text` live in `src/app/globals.css`; there is no Tailwind config file). The backend is external (`NEXT_PUBLIC_BASE_URL`, e.g. `https://dev.markettoll.com/api/v1`); this repo has no API routes. `@/*` maps to `src/*`.

Files under `src/app/` are thin wrappers that render a view from `src/features/<feature>/`. A feature holds its own `components/`, `api/` (`*.service.ts` for HTTP calls, `*.queries.ts` / `*.mutations.ts` for TanStack Query hooks), `hooks/`, `schemas/` (Zod, used with react-hook-form) and `types/`. `User`, `AuthState`, `ApiResponse` and similar are global types declared in `.d.ts` files, used without imports.

`src/proxy.ts` is the route guard (Next 16's replacement for `middleware.ts`); route lists are in `src/config/routes.ts`. Everything under `/live-stream` is protected, viewers included.

## Auth

The session is stored redundantly and the copies must stay in sync: the `auth-token` cookie (the only one the proxy can see), `localStorage` keys `auth-token`, `user` and `auth-user`, and the Redux `auth` slice (the only slice in the store).

- `AuthRehydrator` in `src/providers/index.tsx` restores Redux from storage on load.
- SSO arrives as `?token=<JSON user object containing its token>`, handled both there and in `use-login.ts`.
- `src/lib/axios.ts` attaches the bearer token and turns error responses into a plain `Error` carrying the server message, so callers cannot read `err.response`.
- After login, `role === "client"` goes to `/`, other roles to `/dashboard`, unless a host live session or a `redirect` param takes precedence.

## Live streaming

Two realtime systems work together:

- **Socket.IO** (`features/live-stream/services/live-socket.service.ts`) is the control plane: create, join, end, chat, co-host invites, product changes. It connects to the origin of `NEXT_PUBLIC_BASE_URL`, without the `/api/v1` path.
- **100ms** (`@100mslive/react-sdk`) is the media plane. Its auth tokens come back in socket acks. `services/hms.service.ts` is an unused placeholder, not a token source.

Use the `liveSocketService` singleton, never `io()` directly. Subscribe with `liveSocketService.on/off` instead of on the raw socket: the service re-binds registered listeners when the socket is replaced. Emits go through `emitWithAck`, which resolves with `{ success: false, error }` on disconnect or timeout rather than rejecting.

Flow across pages, with state handed over through web storage:

1. `/create-live-stream` saves `draft_live_stream`.
2. `/pre-stream-setup` (`/pre-live-setup` renders the same view) emits `live:create`, stores `hms_token_<liveId>`, `current_host_live_id`, camera/mic state, poster and products, then routes to `/live-stream/<liveId>`.
3. Viewers join from the home view, which emits `live:join` and stores a one-time `viewer_join_token_<liveId>`. The stream page consumes it, and calls `joinLive` itself only on a direct visit.
4. `GlobalLiveReconnectListener`, mounted in the providers, handles `live:host-reconnected` / `live:reconnected` on any page and sends hosts and co-hosts back to their stream.

Backend payload shapes vary (`_id` / `id` / `liveId`, `data.live` / `live`, products populated or bare IDs), hence the defensive parsing. Use `isValidLiveProduct` and `extractProductImageUrl` from `features/home/api/lives.service.ts` for product data.

Most of the stream behaviour is in `live-stream-page-view.tsx` (about 2,200 lines) and `live-video-grid.tsx`.

## Pitfalls

- There are two `QueryClient` instances. The app renders with the one created in `src/providers/index.tsx`, while several components call `invalidateQueries` on the unused singleton from `src/lib/query-client.ts`, which has no effect. Use `useQueryClient()` in new code.
- `src/app/dashboard`, `features/products` (DummyJSON), `store/slices/products.slice.ts` and the `data/mock-*.ts` files are scaffold or mock leftovers, not real product data.
- Several routes are duplicated at the top level and under `/auth` (and `/account/peronal-info` alongside `personal-info`); check which one is linked before editing.
