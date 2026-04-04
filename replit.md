# AutoReel AI

## Overview

AutoReel AI is a multi-agent faceless YouTube Shorts video generation system. Users enter a topic and the pipeline automatically generates a complete script, scene-by-scene images via Gemini AI, and browser-based voiceover narration.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **AI**: Gemini via Replit AI Integrations (script generation + image generation)
- **Frontend**: React + Vite + Tailwind + Framer Motion

## Architecture

### Frontend (`artifacts/autoreel/`)
- React + Vite + Wouter routing
- Dark cinematic theme (deep navy + electric purple)
- Pages: `/` (Generator), `/jobs` (History), `/jobs/:id` (Detail)

### Backend (`artifacts/api-server/`)
- Express 5 REST API at `/api`
- Routes: `/api/autoreel/generate-script`, `/api/autoreel/generate-image`, `/api/autoreel/jobs`
- Gemini integration for script writing (gemini-3-flash-preview) and image generation (gemini-2.5-flash-image)

### AI Pipeline
1. **Script Agent**: Gemini generates structured JSON script with 6-8 scenes
2. **Image Agent**: Gemini generates scene-specific images sequentially (matching each scene's visual prompt)
3. **Voiceover**: Browser Web Speech API for in-browser TTS narration

### Database (`lib/db/`)
- `jobs` table: stores generation jobs with topic, status, script JSON, scene_images JSON
- `conversations` + `messages` tables: from Gemini integration template

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas
- `pnpm --filter @workspace/db run push` — push DB schema changes
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Environment Variables

- `AI_INTEGRATIONS_GEMINI_BASE_URL` — Replit AI proxy URL (auto-configured)
- `AI_INTEGRATIONS_GEMINI_API_KEY` — Replit AI key (auto-configured, dummy value)
- `DATABASE_URL` — PostgreSQL connection string (auto-configured)
- `SESSION_SECRET` — Session secret

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
