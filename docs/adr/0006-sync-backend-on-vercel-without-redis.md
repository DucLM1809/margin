# The sync backend is NestJS, Prisma and Postgres on Vercel, without Redis

The SRS plans a NestJS API on Fastify with Postgres, Redis, BullMQ and Socket.IO, hosted as a container on Fly.io or Render. We keep NestJS, Prisma, Postgres and the shared zod DTOs from `packages/core`, but deploy the API on Vercel beside the web app, with Postgres from the Vercel Marketplace, and leave out Redis, BullMQ and Socket.IO for now. The web app already deploys to Vercel with a preview per pull request, so the API gets the same previews and one platform; and nothing in v1 needs Redis yet: the magic-link email is sent inside the request, there is one API instance's worth of load, and realtime delivery to other Devices does not need a socket fan-out adapter at this size.

## Consequences

- The API lives in `apps/api` and is served on the web app's own origin at `/api/v1`, so the refresh token can be an httpOnly first-party cookie that Safari's tracking protection does not block.
- It is served by one Vercel Function in the web app's project (`apps/web/api/v1.js`, reached through a rewrite) rather than Vercel Services, which is in beta and would need the project's root directory moved. The function runs the Nest app bundled by `apps/api`'s build. Each pull request's preview runs on its own Neon database branch.
- Sign-in is by magic link only (SRS Q1), sent through Resend from the Vercel Marketplace; Google and Apple sign-in come later. Locally and in CI a test-only mail sink in the API records the last link instead.
- Realtime delivery (NFR-07, 10 s) is polling: a visible tab pulls changes since its cursor every 5 s and on focus or coming back online, and pushes its own changes at once, except Reading positions, which are pushed at most once a second (Page turns come quickly); the worst case stays within 10 s. A socket would need Redis to reach every function instance; Server-Sent Events are the next step if polling stops being enough.
- Background work the SRS gives to BullMQ (tombstone purge, cover thumbnails) runs on a schedule instead of a queue when it arrives.
- The presigned-URL book endpoints stay unbuilt (ADR-0001), and the OPDS proxy is out of scope.
- Adding Redis later is additive: a Socket.IO Redis adapter or a queue can arrive when load or features need them, without changing the API's shape.
