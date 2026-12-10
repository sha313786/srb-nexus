# SRB NEXUS Repository Audit

**Source:** `E:\CLAUDE(web)\nexus` (cloned from `https://github.com/sha313786/srb-nexus`)
**Date:** 2026-12-10

## Summary

SRB NEXUS is a real Discord infrastructure/security application. It contains a working Fastify API, a `discord.js` bot with ~60 slash commands, a PostgreSQL schema, security engines (anti-spam, anti-scam, anti-raid, whitelist), and a React dashboard component set that is **not wired into the running server**.

## Strengths

- Modular Fastify REST API with JWT cookie sessions and Discord OAuth2.
- PostgreSQL pool (`pg`) with connection tuning, SSL fallback, and idle error handling.
- Real security engines: anti-spam, anti-scam, anti-raid, whitelist/emexptions, security event logging.
- Comprehensive slash-command suite: moderation, economy, leveling, music, tickets, giveaways.
- Dockerfile + docker-compose with PostgreSQL 16 bootstrapping documented.

## Issues Found

### 1. Build/typecheck is broken
`npx tsc --noEmit` exits with over 2000 errors:
- Missing module declarations for `axios`, `@fastify/cookie`, `@fastify/jwt`, `@fastify/static`, `@fastify/cors`, `next`, `react`, `react-dom`.
- `FastifyReply` lacks `clearCookie`/`setCookie` (likely Fastify v5 type mismatch / missing plugin declarations).
- `FastifyRequest` lacks `jwt`/`jwtVerify`/`user`/`cookies`.
- React/JSX panels fail because `JSX.IntrinsicElements` is not resolvable (`react` types not available).
- `copyfiles` likely needs to be a devDependency.
- `tailwindcss` CLI missing initially (fixed by installing `tailwindcss` as devDependency).

### 2. API route wiring incomplete
`src/api/server.ts` only registers `healthRoutes`, `authRoutes`, `guildRoutes`, and `leadsRoutes`. These route modules exist but are **not registered**:
- `economy.ts`
- `levels.ts`
- `moderation.ts`
- `music.ts`
- `security.ts`
- `tickets.ts`
- `tournaments.ts`
- `welcome.ts`

### 3. Dashboard architecture split / unused
- Static HTML dashboard lives under `public/` and is served by Fastify (`index.html`, `dashboard.html`).
- React dashboard (`src/app.tsx` + `src/components/dashboard/`) exists but is **never imported/rendered** by any route or build step.
- Two competing implementations (static HTML vs React) without a coherent frontend strategy, contradicting the mandate to pick one coherent architecture.

### 4. Security hardening concerns
- `JWT_SECRET` falls back to a hardcoded default: `'fallback_secret_key_change_in_production'` (`src/api/server.ts:39`).
- CORS is set to `origin: true` (allows any origin) with credentials enabled — permissive for a management dashboard.
- Cookie session is unsigned (`signed: false`) — token integrity not cryptographically verified.
- Anti-scam (`src/security/antiScam.ts`) performs a **direct kick** on first matched pattern with no threshold, escalation, or configuration gating — risks aggressive false-positive punishment.

### 5. Database
- Schema has overlapping tables (`guild_settings` vs legacy `module_*` tables) but no migration strategy.
- Indexes exist only on a few tables (`moderation_logs`, `security_events`, `user_warnings`).
- No connection-pool metrics, no transaction wrapper examples, no data-retention policy.

### 6. Missing TypeScript config alignment
- `tsconfig.json` likely not strict enough for the React panels / Fastify plugins, contributing to implicit `any` errors.

## Recommended Modernization (Per Master Prompt)

1. **Tech stack**: Node.js LTS + TypeScript + Discord.js v14 + Fastify + PostgreSQL + Zod + Pino. Keep `next`/`react` out unless a single coherent dashboard is chosen; otherwise drop unused React deps to reduce attack surface.
2. **API**: register all route modules, add Zod request/response validation, auth middleware, role/guild permission middleware, rate limiting, CORS restrictions, secure signed cookie sessions, CSRF where applicable.
3. **Database**: add indexes on foreign-key-ish columns, add transaction wrappers for economy transfers, add migration management, document retention.
4. **Security**: require `JWT_SECRET` (no fallback), restrict CORS origins, signed cookies, configurable anti-scam thresholds with safeguards, no direct kick on first match without owner config.
5. **Dashboard**: choose one architecture. Since Fastify already serves static HTML and the React dashboard is unwired, either (a) drop the React dashboard and polish static HTML + Tailwind, or (b) make Next.js the single frontend and have Fastify serve only API.
6. **Build**: fix `tsc`, ensure `copyfiles` and `tailwindcss` are proper devDependencies, add a `start` that runs compiled `dist/index.js`.
7. **Tests**: add build, typecheck, lint, API endpoint, auth, permission, and security-engine checks.

## Next Step

Write `docs/superpowers/specs/AUDIT.md` (this file), then proceed to Phase 2: fix API route registration + security hardening.
