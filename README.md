# MCE E-Sport — College Esports Championship

Full-stack tournament management platform for **Free Fire** and **BGMI** (4-player squads, ₹99 per team) built with React, Vite, TypeScript, Express.js, SQLite (`node:sqlite`), and Nodemailer.

## Requirements

- **Node.js `>= 22.13.0`** (required for built-in `node:sqlite`)
- **npm**

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in optional SMTP/email settings:
   ```bash
   cp .env.example .env
   ```
3. Initialize the Super Admin account (one-time):
   ```bash
   npm run setup:admin
   ```
4. Start the development server (runs both Express API and Vite middleware on port `3000`):
   ```bash
   npm run dev
   ```

## Production Build & Start

```bash
npm install
npm run build
npm start
```

- `npm run build` compiles the React frontend to `dist/` and bundles `server.ts` to `dist/server.cjs`.
- `npm start` launches `dist/server.cjs` with `NODE_ENV=production`, serving both `/api/*` endpoints and the React SPA from `dist/`.
- The server listens on `0.0.0.0` using `process.env.PORT || 3000`.

## Deploying on Render (Single Web Service)

1. Create a **New Web Service** connected to `shivmkr/MCE-E-Sport` (`main` branch).
2. Configure build and start settings:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. **Permanent Data Storage (Important so data never resets after sleep/redeploy):**
   - **Recommended (Free Forever):** Create a free PostgreSQL database on **Neon** (`neon.tech`) or **Supabase**, and set `DATABASE_URL` in Render's **Environment** tab. All registrations, admin updates, custom games/forms, uploaded QR codes, and payment screenshots are stored directly inside PostgreSQL and remain permanent forever—even when a Render Free Web Service sleeps or redeploys.
   - **Alternative (Paid Render Plan):** Attach a Render **Persistent Disk** mounted at `/var/data` and set `DATABASE_PATH=/var/data/tournament.db` and `UPLOADS_DIR=/var/data/uploads`.
4. Set environment variables in the Render dashboard (see `.env.example`):
   - `NODE_ENV=production`
   - `DATABASE_URL=<your-postgresql-connection-string>`
   - `SESSION_SECRET=<long-random-secret>`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAIL`
   - Optional if keeping Vercel frontend: `CORS_ORIGIN=https://mce-e-sport.vercel.app`
5. Create the Super Admin account in the Render Shell:
   ```bash
   ADMIN_EMAIL=shivamkumarsv616@gmail.com ADMIN_PASSWORD=<your-strong-password> npm run setup:admin
   ```
   Alternatively, open `/admin` right after deploy to claim the initial Super Admin password via the secure one-time setup form.
