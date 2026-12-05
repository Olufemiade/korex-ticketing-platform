# Nine Build milestones

This implementation supplies a working end-to-end foundation for the nine course builds.

1. **Domain core in terminal** — booking rules, inventory, IDs, capacity validation and demo.
2. **Search, sorting and first tests** — event search endpoint and automated domain tests.
3. **Architecture, state machine and server skeleton** — layered source files, HTTP API, health endpoint and static frontend.
4. **Working REST API** — authentication, event publishing, booking, mock payment and attendee booking endpoints.
5. **SQLite and overselling fix** — SQLite persistence, foreign keys, transactions using `BEGIN IMMEDIATE`, inventory updates.
6. **Frontend on mock data / API** — responsive HTML/CSS/JS event discovery, organizer form and attendee dashboard.
7. **Login, roles and connected app** — attendee registration, login sessions, organizer/staff role enforcement and private data.
8. **Refunds, waitlist, expiry and real test suite** — time-based refund policy, waitlist offers with 15-minute expiry, unit tests.
9. **QR check-in, CI and security** — HMAC-signed ticket payloads, duplicate check-in rejection, security headers and rate limiting.

## Suggested branch workflow

For each milestone, create `build-N`, implement and test the milestone, update `docs/ai-log.md`, open a pull request into `main`, review it, then merge.
