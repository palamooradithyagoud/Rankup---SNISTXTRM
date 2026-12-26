# Rank Up Backend (FastAPI + Supabase PostgreSQL + WhatsApp Web JS)

## Services

1. **WhatsApp OTP Sender (`Backend/whatsapp-service`)** — Node.js service using `whatsapp-web.js` + `LocalAuth` on `http://127.0.0.1:3002`.
   - Open `http://localhost:3002` in your browser and scan the QR code once with **WhatsApp → Linked Devices → Link a Device**.
2. **FastAPI Backend (`Backend/main.py`)** — Runs on `http://127.0.0.1:8000`.
   - Connects to Supabase PostgreSQL via `DATABASE_URL` in `Backend/.env` (automatically creates `rankup_users` and `rankup_otp_codes` via SQLAlchemy; falls back to `rankup_local.db` if port `5432` is blocked by a firewall).
   - `GET /api/auth/google/url` & `POST /api/auth/google/callback` — Google OAuth 2.0 code exchange + `id_token` verification + user upsert.
   - `POST /api/auth/send-otp` & `POST /api/auth/verify-otp` — WhatsApp OTP generation, verification, and user phone linking.
   - `GET /api/auth/me` & `POST /api/auth/profile` — Session user retrieval and onboarding persistence.

## Google Developer Console Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create/select a project.
2. Go to **APIs & Services → OAuth consent screen**, select **External**, set App name to `Rank Up`, add `openid`, `email`, and `profile` scopes, and add your Google email under **Test users**.
3. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID** and choose **Web application**.
4. Add **Authorized JavaScript origins**:
   - `http://localhost:3000`
   - `http://127.0.0.1:3000`
5. Add **Authorized redirect URIs**:
   - `http://localhost:3000/api/auth/google/callback`
   - `http://127.0.0.1:3000/api/auth/google/callback`
6. Copy the **Client ID** and **Client Secret** into `Backend/.env`:
   ```env
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=your-client-secret
   ```
