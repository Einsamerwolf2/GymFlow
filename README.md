# ❚█══█❚

# GymFlow Gym Management System (Open-Source)

**GymFlow** is a modern, open-source gym management platform built for independent fitness centers and startups. Designed with scalability and simplicity in mind, it streamlines everyday operations—from membership tracking to payment management—through an intuitive admin interface.

> **Vision:** Build an accessible, open-source foundation for gym digitalization that can scale into a fully managed SaaS platform.

---

## 🚀 Overview

**GymFlow** helps gyms transition from manual tracking to smart, data-driven management.  
The current increment focuses on front-desk member registration, membership sales,
payments, check-in/check-out, and membership-expiry alerts:

- Manage member profiles and records
- Monitor check-ins and attendance
- Track payments and renewals
- Create and manage membership packages
- Configure business settings with flexibility

> Built for modern gyms that want to grow fast and operate efficiently.

---

## 🧩 Features

| MODULE        | DESC                                                     |
| ------------- | -------------------------------------------------------- |
| **Dashboard** | View summaries of members, revenue, and active check-ins |
| **Members**   | Add, edit, and track gym-goer profiles                   |
| **Check-In**  | Record attendance and manage live gym entries            |
| **Payments**  | Track payments, renewals, and outstanding balances       |
| **Promo**     | Promotion management is not yet implemented              |
| **Settings**  | Configure environment, access, and preferences           |

---

## 🏗️ Tech Stack

| Layer             | Technologies                                     |
| ----------------- | ------------------------------------------------ |
| **Frontend**      | React, TypeScript, Vite, Tailwind CSS, ShadCN UI |
| **Backend**       | Node.js, Express.js                              |
| **Database**      | PostgreSQL (via Prisma ORM)                      |
| **Desktop**       | Electron, Windows installers                     |
| **Design System** | ShadCN / TweakCN with OKLCH color palette        |

---

## 📦 Development and local pilot

Install Node.js and PostgreSQL on the reception PC, configure `.env` and
`.migration.env` at the repository root, then install dependencies with
`npm install` in both `client` and `server`. Provision a restricted database
role for the API with `npm run db:provision-app-role` from `server`. Apply
migrations with `npm run prisma:migrate`, then create the first Super Admin
with `npm run seed`.

For web testing, run `npm run dev` in `server` and `npm run dev` in `client` in
separate terminals. The dev web client intentionally shows the receptionist
PIN option for testing. `npm run build:app` at the repository root builds both
applications; with `NODE_ENV=production`, the API serves the built web app
locally. Separate Windows installers for Reception and Management have been
built, but installation, updates, restart and LAN operation have not yet been
validated end to end on clean Windows machines. The installers are unsigned;
see the operational guide before distributing them or using real personal data.

## 🧱 Project Structure

```pgsql
GymFlow/
├── client/           React frontend, Electron shells and installer scripts
├── server/           Express API and Prisma schema and migrations
├── docs/             User manual and operational guide
├── .env              Local runtime configuration
└── .migration.env    Local administrative migration configuration
```

## ⚙️ Environment

Copy `.env.example` to `.env` and `.migration.env.example` to `.migration.env`
in the project root. Put the administrative database URL only in
`.migration.env`. Run `npm run db:provision-app-role` from `server`; it creates
the `gymflow_app` role, stores its restricted URL in `.env`, and preserves the
administrative URL in `.migration.env`. The API refuses to start if its
`DATABASE_URL` role is a superuser or has `BYPASSRLS`.
Never ship `.migration.env` with the application. Both files are excluded by
`.gitignore`.
The server's Prisma migration scripts load both files; the API runtime uses
only the restricted `DATABASE_URL`.
For the web client, copy `client/.env.example` to `client/.env.local` and set
`VITE_API_URL` to the API's base URL.

For production, use a unique high-entropy `JWT_SECRET`, a strong
`DEFAULT_ADMIN_PASSWORD`, a database account with only the required privileges,
and deployment-managed secrets rather than a checked-in env file. Configure
`CLIENT_URL` for the deployed frontend and keep backups of the PostgreSQL
database.

The Prisma schema and initial migration define staff roles, member records,
payments, attendance, body measurements, and workout plans. Run
`npm run prisma:migrate` from `server` to apply migrations in development.

### Backend foundation

The API starts only after PostgreSQL is reachable and requires separate,
random `JWT_SECRET` and `CREDENTIALS_PEPPER` values of at least 32 bytes.
Keep `CREDENTIALS_PEPPER` stable and backed up: changing it invalidates stored
password and PIN hashes. Restrict `PIN_ALLOWED_CIDRS` to the actual gym LAN,
and use HTTPS when staff credentials cross a network you do not fully trust.
Production also requires `PIN_ALLOWED_CLIENT_ORIGINS`; the web client must not
be on that allowlist. The Windows shell uses the `gymflow://app` origin.
Do not trust forwarded IP headers unless `TRUSTED_PROXY_CIDRS` contains only
the addresses of proxies you operate; production requires an explicit
`PIN_ALLOWED_CIDRS` and excludes loopback by default. When running behind a
reverse proxy, configure that proxy's trusted IP range and verify it overwrites
forwarded-client headers, or remote requests may appear to originate from the
proxy's local address.
Run `npm run seed` from `server` once to create the GymFlow gym and its initial
super-admin account. The seed never replaces credentials for an existing
account.
After configuring the required secrets, run `npm run prisma:migrate`, then
`npm run seed` and `npm run dev` from `server`; start the web app with
`npm run dev` from `client`.
Use `npm run prisma:deploy` to apply committed migrations in a deployment
environment; do not use the development reset script against production.
See [the operational guide](./docs/GUIA-OPERACAO-MIGRACOES-UTILIZADORES.md)
for migration, staff-account, recovery, offline-operation, and log instructions.
See [users.md](./users.md) for the initial role and privilege profiles.

`POST /api/auth/pin-login` accepts only the receptionist's 4-digit PIN.
`POST /api/auth/login` accepts a username/email and password for other staff.
The web production build hides and rejects PIN login; it is enabled in the
development web client for testing and in the Reception Windows shell.
The API additionally checks both the configured LAN CIDRs and request origin.
Origin checks restrict browser clients but are not cryptographic device
attestation. PIN login is rate-limited and account lockout applies. Use
`POST /api/accounts` as an authorized administrator to create gym-scoped staff
accounts; `GET /api/auth/me` returns the current account. Access tokens are
short-lived JWTs and account role/activity is rechecked on each authenticated
request.

An authorized administrator can reset another staff member's credential with
`POST /api/accounts/:id/recovery`. The one-time temporary credential expires
after 15 minutes and must be changed at first sign-in. Do not send it over an
insecure channel. If no Super Admin can sign in, run `npm run recover:super-admin`
from `server` on a trusted machine with access to the configured database. The
command asks for the Super Admin email, prints a one-time temporary password,
and requires changing it at sign-in. Keep that output private.

The current role permission matrix is in
`server/src/auth/permissions.ts`. API handlers must always filter data by the
authenticated account's `gymId`; do not trust a client-supplied gym identifier.
The database has a unique constraint preventing concurrent duplicate open
attendance records. Member registration, membership sales, check-in, and
check-out require an `Idempotency-Key`; the mutation and its response are stored
in the same database transaction. Expired keys are retained for 30 days and
cleaned up by the API. Member and financial operations are recorded in the
append-only audit log.

Reception workflow rules:

- A member code is assigned on registration. A member can be registered before
  their first membership is sold.
- Membership sales require a full payment in MZN using CASH, POS, MPESA,
  EMOLA, or BANK_TRANSFER. One method is selected per sale; split/partial
  payments are not supported.
- Managers and administrators configure active membership plans in Settings.
  Reception staff select an active plan rather than entering a price manually.
  Editing or deactivating a plan affects future sales only: each sale retains a
  snapshot of the plan name, duration, and price.
- Membership prices are captured at sale time. `endDate` is the exclusive
  expiry date; access is allowed before that date. A membership with an
  insufficient paid total does not allow entry.
- Paid memberships warn in yellow during their final seven calendar days.
  The five calendar days beginning on the expiry date are the brown grace
  period and still permit check-in. After grace, access is blocked and the
  membership displays red; cancelled memberships also display red.
- The reception alert strip refreshes every minute while a staff session is
  open. Check-in is enforced by the API, not just by the web UI.

For the pilot, the reception PC is the local authority: it runs PostgreSQL and
the GymFlow API, and serves the production web build. The gym can continue
using that local installation without internet. Other LAN devices need the
reception PC reachable; configure `VITE_API_URL`, `CLIENT_URL`, and HTTPS
appropriately for the network. Hosted-cloud synchronization and offline write
queues on disconnected client devices are not implemented. A QR code should
pair a device or carry a short-lived pairing
token, not member, health, or payment records.

This pilot is not yet a production certification. Before a live gym rollout,
the Windows installers and local service, device enrollment, data protection,
tested backups and restore, deployment TLS, and operational monitoring still
need implementation or validation. Personal data is currently readable in the
database, and automated backup and restore are not implemented.
Disconnected clients cannot write transactions until they reconnect to the
local server. Do not expose the API directly to the internet.

## 🎨 Brand Identity

GymFlow’s design system is powered by **ShadCN / TweakCN**, customized with an **OKLCH-based** palette for balanced contrast and accessibility.

```css
:root {
  --background: oklch(1 0 0);
  --foreground: oklch(0.445 0.0898 146.8);
  --primary: oklch(0.445 0.0898 146.8);
  --primary-foreground: oklch(0.97 0 0);
}
```

> The UI is designed for clarity, simplicity, and scalability — mirroring the vision of lifting gym operations to the digital era.

---

## 🤝 Open Source & Collaboration

GymFlow is open source and welcomes community contributions.
We encourage developers, gym owners, and contributors to share ideas, report issues, or participate in active development.

---

## ⚖️ License

This project is distributed under the MIT License.
See the LICENSE
file for more information.
