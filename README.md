# Evently — Event Ticketing and Booking Platform

A full-stack capstone implementation based on the supplied course brief. It uses HTML, CSS, browser JavaScript, Node.js 22.13+, SQLite and Node's built-in test runner. It intentionally avoids framework dependencies.

## Requirements

- Node.js **22.13.0 or newer**
- Git
- A terminal

Check your Node version:

```bash
node --version
```

## Run locally

```bash
git clone <your-repository-url>
cd event-ticketing-platform
cp .env.example .env
npm run demo
npm start
```

Open `http://localhost:3001` (or the port configured by `PORT` in `.env`).

On Windows PowerShell, copy the environment example with:

```powershell
Copy-Item .env.example .env
```

The npm scripts load `.env` when present. The project uses native Node modules, so no `npm install` is required. Node may print an experimental warning for `node:sqlite`.

## Demo accounts

The demo script creates these local accounts:

| Role | Email | Password |
|---|---|---|
| Organizer | organizer@example.com | DemoPass123! |
| Attendee | attendee@example.com | DemoPass123! |
| Staff | staff@example.com | DemoPass123! |

Change the demo password before sharing a running instance. Demo accounts are for local development only.

## Main features

- Public event discovery and search
- Organizer event creation and publishing
- Attendee registration and login
- Ticket-tier inventory and booking
- Mock payment confirmation
- Booking history and cancellation
- Refund policy: 100% at least 7 days before the event; 50% from 48 hours to 7 days; 0% inside 48 hours
- Waitlist queue and 15-minute offer window
- HMAC-signed ticket tokens
- Staff-only ticket check-in; duplicate scans rejected
- SQLite persistence and transactional inventory updates
- Server-side validation, role checks, security headers and basic rate limiting

## Run tests

```bash
npm test
```

## Run the benchmark

```bash
npm run benchmark
```

It compares array `find` with `Map.get` for repeated reference lookups. Exact timings depend on your computer.

## Deploy on Vercel

The repository includes a Vercel serverless entry point and routing configuration. Deploy from the project root with:

```bash
npx vercel
```

Set `TICKET_SECRET` to a long random value in the Vercel project environment variables. Native SQLite is stored in the serverless temporary directory by default, so data may not persist across cold starts or instances. For durable production use, replace `src/db.js` with a hosted database.

## API overview

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/health` | Public |
| POST | `/api/auth/register` | Public; attendee role only |
| POST | `/api/auth/login` | Public |
| POST | `/api/auth/logout` | Logged in |
| GET | `/api/me` | Logged in |
| GET | `/api/events?q=` | Public |
| GET | `/api/events/:id` | Public |
| POST | `/api/events` | Organizer |
| PATCH | `/api/events/:id/publish` | Event owner organizer |
| POST | `/api/bookings` | Attendee |
| GET | `/api/bookings/mine` | Attendee |
| POST | `/api/bookings/:id/cancel` | Booking owner |
| POST | `/api/waitlist` | Attendee |
| POST | `/api/waitlist/accept` | Waitlisted attendee |
| POST | `/api/staff/checkin` | Staff |
| GET | `/api/organizer/summary` | Organizer |

Authenticated requests send `Authorization: Bearer <token>`.

## Important capstone notes and limitations

1. **Payments are simulated.** No payment gateway is connected and no real funds are transferred.
2. **Ticket QR representation:** the backend creates a signed ticket token that can be encoded as a QR payload. The staff screen in this starter accepts the token pasted from the attendee's ticket. A production camera scanner and QR image renderer should be added and tested with a QR library.
3. **Waitlist:** cancellation creates an offer for the oldest waiting entry for 15 minutes. A production system should add a scheduled worker to expire offers, notify attendees and safely advance the queue if an offer is not accepted.
4. **Sessions:** this starter uses bearer tokens in browser local storage for a compact capstone demonstration. Production deployments should use secure, HttpOnly, SameSite cookies, CSRF protection, stronger session lifecycle controls and HTTPS.
5. **Refunds:** the policy is an example implementation and should be confirmed with the event organizer before real use.
6. **Production readiness:** add email notifications, audit logs, database backups, stronger rate limiting, monitoring, CI, and comprehensive integration/concurrency tests before public deployment.

## Project structure

```text
.
├── server.js
├── src/
│   ├── db.js
│   └── domain.js
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── test/
│   └── domain.test.js
├── scripts/
│   ├── demo.js
│   └── benchmark-lookup.js
└── docs/
    ├── milestones.md
    ├── user-stories.md
    └── ai-log.md
```

## Git workflow for each build

```bash
git checkout -b build-1
# implement and test the milestone
npm test
git add .
git commit -m "Build 1: implement domain core"
git push -u origin build-1
```

Open a pull request from `build-1` into `main`, review it, and merge. Repeat with `build-2` through `build-9`. Never push directly to `main`, and never commit `.env` or secrets.
