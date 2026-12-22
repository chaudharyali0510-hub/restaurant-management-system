# Bazm Restaurant Management System (RMS)

An AI-powered, all-in-one restaurant platform built with the **MERN stack + Socket.io**, featuring:
- **Customer Website:** Menu browsing, dish customization (portions & add-ons), cart & checkout, live order tracking, Google Sign-In & Email OTP login, customer profile, and dine-in QR feedback.
- **Role-Based Staff & Admin Dashboard:** Orders, POS, Dine-in Tables, Kitchen Display, Delivery Riders, Menu & Recipe Management, Inventory (with optional ingredient costing & expiry tracking), Customers, Staff Approvals, Reports (CSV/PDF), Feedback Analytics, and an **Admin-only AI Business Advisor** with reversible **Approve & Execute / Undo** actions.
- **Omnichannel AI & Automation (Optional Docker Stack):** Website AI Chatbot (**Chatwoot** + **Gemini**), WhatsApp Conversational Order Bot with automatic PDF bills (**WAHA** + **n8n**), and two-way human/management handoff inside Chatwoot.

---

## Services & Ports at a Glance

| Service | Local URL | Required? | What It Does |
|---|---|---|---|
| **Frontend Website & Dashboard** | http://localhost:3000 | **Yes** | Customer storefront + Admin/Staff dashboard (React + Vite) |
| **Backend API + Socket.io** | http://localhost:5000 | **Yes** | Express server, business logic, real-time updates, AI orchestration |
| **Chatwoot (Docker)** | http://localhost:3001 | Optional | Live website chat widget + unified Website & WhatsApp agent inbox |
| **WAHA WhatsApp Gateway (Docker)** | http://localhost:3002/dashboard | Optional | Connects a WhatsApp number to your local automation |
| **n8n Workflow Engine (Docker)** | http://localhost:5678 | Optional | Routes incoming WhatsApp messages between WAHA and Express |
| **MailHog (Docker)** | http://localhost:8025 | Optional | Local email inbox for testing Chatwoot emails |

> **Good to know:** You can run **just the Website (`:3000`) and Backend (`:5000`)** without Docker if you only want to test the core restaurant system. Docker is only needed when you want local Chatwoot, WAHA, and n8n.

---

## 1. Software Prerequisites (Install These First)

Before pulling the code, install the following free tools on your computer:

1. **Git** — Downloads and updates the project code.
   - Download: https://git-scm.com/downloads
   - Verify in terminal: `git --version`
2. **Node.js 20+ (LTS)** — Runs both the backend server and the frontend website.
   - Download: https://nodejs.org/ (choose the **LTS** version)
   - Verify in terminal: `node -v` (should show `v20.x` or higher) and `npm -v`
3. **MongoDB Database** (choose one):
   - **MongoDB Atlas (Recommended — Free Cloud DB):** Create a free cluster at https://www.mongodb.com/atlas and copy your connection string (`mongodb+srv://...`).
   - **OR Local MongoDB Community Server:** Running on `mongodb://localhost:27017/restaurant-db`.
4. **Docker Desktop** *(only needed for Chatwoot, WAHA, and n8n)*:
   - Download: https://www.docker.com/products/docker-desktop/
   - Make sure you have at least **10 GB of free disk space** on the drive Docker uses, and open Docker Desktop until it says **Engine running**.

---

## 2. Project Dependencies Explained (Plain English)

You do **not** need to install these manually — `npm install` downloads them automatically. Here is what each dependency does:

### Backend (`server/package.json`)
| Package | Purpose |
|---|---|
| `express` | Core web server handling all `/api/*` routes |
| `mongoose` | Connects Node.js to MongoDB and validates data models |
| `socket.io` | Pushes live order, kitchen, and table updates without page refresh |
| `jsonwebtoken` | Creates and verifies login session tokens (JWT) |
| `bcryptjs` | Securely hashes user passwords (never stored in plain text) |
| `google-auth-library` | Verifies "Continue with Google" sign-in tokens |
| `nodemailer` | Sends 6-digit email OTP verification and password reset emails |
| `helmet` & `cors` | Adds HTTP security headers (CSP, HSTS) and restricts allowed website origins |
| `express-rate-limit` | Protects endpoints and AI routes from spam and brute-force attacks |
| `pdfkit` | Generates downloadable/WhatsApp-ready official PDF order bills |
| `qrcode` | Generates dine-in feedback QR codes for orders |
| `sharp` | Optimizes uploaded menu and category images |
| `dotenv` | Loads secret configuration from `server/.env` |
| `nodemon` *(dev)* | Auto-restarts the backend when code files change |
| `mongodb-memory-server` *(dev)* | Runs isolated throwaway databases for automated tests |

### Frontend (`client/package.json`)
| Package | Purpose |
|---|---|
| `react` & `react-dom` | Builds the interactive user interface |
| `react-router-dom` | Handles page navigation (`/`, `/login`, `/checkout`, `/track`, `/feedback`, `/profile`, `/admin`) |
| `socket.io-client` | Receives live order and kitchen updates in the browser |
| `vite` & `@vitejs/plugin-react` | Fast development server (`:3000`) and production bundler |

### Docker Containers (Optional Omnichannel Stack)
| Image | Purpose |
|---|---|
| `chatwoot/chatwoot:latest` | Chatwoot web server (`rails`) and background worker (`sidekiq`) |
| `pgvector/pgvector:pg16` | PostgreSQL database for Chatwoot |
| `redis:alpine` | Fast in-memory queue/cache for Chatwoot |
| `mailhog/mailhog:latest` | Local test email inbox for Chatwoot (`:8025`) |
| `devlikeapro/waha:noweb` | Lightweight WhatsApp HTTP API gateway (`:3002`) |
| `n8nio/n8n:latest` | Visual workflow automation connecting WAHA and Express (`:5678`) |

---

## 3. Step-by-Step Setup Guide (Core App)

### Step 1: Pull / Clone the Repository
Open **PowerShell** (Windows) or **Terminal** (macOS/Linux):

```powershell
git clone https://github.com/chaudharyali0510-hub/restaurant-management-system.git
cd restaurant-management-system
```

*(If you already cloned it earlier, just run `git pull origin main` inside the folder.)*

---

### Step 2: Install Node.js Dependencies
Run `npm install` inside **both** `server/` and `client/`:

```powershell
cd server
npm install

cd ..\client
npm install
cd ..
```

> **Windows PowerShell Tip:** If PowerShell blocks `npm` with an execution policy error (`running scripts is disabled`), simply replace `npm` with **`npm.cmd`** (e.g., `npm.cmd install` and `npm.cmd run dev`).

---

### Step 3: Create & Configure `.env` Files

Copy the example environment files:

```powershell
copy server\.env.example server\.env
copy client\.env.example client\.env
```

Generate strong random secrets (run this once and copy the output):

```powershell
node -e "const c=require('crypto'); console.log('JWT_SECRET=' + c.randomBytes(32).toString('hex')); console.log('CHATWOOT_WEBHOOK_SECRET=' + c.randomBytes(32).toString('hex')); console.log('WHATSAPP_WEBHOOK_SECRET=' + c.randomBytes(32).toString('hex'));"
```

Open **`server/.env`** and fill in your values:

| Variable | Required? | What to Put |
|---|---|---|
| `MONGODB_URI` | **Yes** | Your MongoDB Atlas connection string (`mongodb+srv://...`) or `mongodb://localhost:27017/restaurant-db` |
| `JWT_SECRET` | **Yes** | Paste the random 64-char `JWT_SECRET` generated above (must be 32+ characters) |
| `PORT` | **Yes** | `5000` |
| `CLIENT_URL` | **Yes** | `http://localhost:3000` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | **Yes** | Default seed admin credentials (`admin@restaurant.local` / `ChangeMe123!` — change after first login) |
| `GEMINI_API_KEY` | Optional (for AI) | Free/paid key from https://aistudio.google.com/apikey |
| `GEMINI_MODEL` | Optional | `gemini-3.5-flash-lite` |
| `GOOGLE_CLIENT_ID` | Optional (Google Login) | Google OAuth Web Client ID |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional (Email OTP) | Gmail SMTP (`smtp.gmail.com`, port `465`, your Gmail + Google App Password) |
| `CHATWOOT_BASE_URL`, `CHATWOOT_BOT_TOKEN`, `CHATWOOT_WEBHOOK_SECRET`, `CHATWOOT_API_TOKEN`, `CHATWOOT_WHATSAPP_INBOX_ID`, `CHATWOOT_ACCOUNT_ID` | Optional (Chatwoot) | Filled in during Step 5 below |
| `WHATSAPP_WEBHOOK_SECRET` | Optional (WhatsApp) | Paste the random 64-char `WHATSAPP_WEBHOOK_SECRET` generated above |

Open **`client/.env`** and fill in your values:

```env
# Use "custom" for built-in chat widget, or "chatwoot" after completing Step 5
VITE_CHAT_PROVIDER=custom
VITE_CHATWOOT_BASE_URL=http://localhost:3001
VITE_CHATWOOT_WEBSITE_TOKEN=

# Optional: must match server GOOGLE_CLIENT_ID (MUST start with VITE_)
VITE_GOOGLE_CLIENT_ID=
```

---

### Step 4: Seed Sample Data & Start the Core App

1. **Seed the database** (creates the default Admin account and sample menu — only needed on a brand-new empty database):
   ```powershell
   cd server
   npm run seed
   ```
2. **Start the Backend Server** (Terminal 1):
   ```powershell
   cd server
   npm run dev
   ```
   Wait until you see: `MongoDB connected` and `Server listening on 5000 (Socket.io enabled)`.

3. **Start the Frontend Website** (Terminal 2):
   ```powershell
   cd client
   npm run dev
   ```
   Open **http://localhost:3000** in your browser!
   - **Customer site:** http://localhost:3000
   - **Admin / Staff login:** http://localhost:3000/login (default: `admin@restaurant.local` / `ChangeMe123!`)

---

## 4. Optional Setup: Local Chatwoot (Live Website Chat & Agent Inbox)

Make sure **Docker Desktop** is open and says **Engine running**.

### Step 5A: Create the `chatwoot` Folder (Outside This Repo)
Create a folder such as `D:\chatwoot` with two files:

1. **`D:\chatwoot\.env`** *(replace the 3 placeholder passwords/secrets with random strings)*:
   ```env
   SECRET_KEY_BASE=<generate-128-char-random-hex>
   FRONTEND_URL=http://localhost:3001
   FORCE_SSL=false
   ENABLE_ACCOUNT_SIGNUP=true
   SAFE_FETCH_ALLOW_PRIVATE_NETWORK=true

   RAILS_ENV=production
   NODE_ENV=production
   INSTALLATION_ENV=docker
   RAILS_LOG_TO_STDOUT=true
   LOG_LEVEL=info
   ACTIVE_STORAGE_SERVICE=local

   POSTGRES_HOST=postgres
   POSTGRES_PORT=5432
   POSTGRES_DATABASE=chatwoot_production
   POSTGRES_USERNAME=postgres
   POSTGRES_PASSWORD=<choose-a-strong-password>

   REDIS_URL=redis://redis:6379
   REDIS_PASSWORD=<choose-a-strong-password>

   MAILER_SENDER_EMAIL=Chatwoot <accounts@chatwoot.local>
   SMTP_ADDRESS=mailhog
   SMTP_PORT=1025
   ```
   > **Important:** `SAFE_FETCH_ALLOW_PRIVATE_NETWORK=true` is required in Chatwoot v4+ so Chatwoot can send webhooks to your local Express server (`http://host.docker.internal:5000`).

2. **`D:\chatwoot\docker-compose.yml`**:
   ```yaml
   x-base: &base
     image: chatwoot/chatwoot:latest
     env_file: .env
     volumes:
       - storage_data:/app/storage
     extra_hosts:
       - "host.docker.internal:host-gateway"

   services:
     rails:
       <<: *base
       depends_on:
         postgres:
           condition: service_healthy
         redis:
           condition: service_started
       ports:
         - "127.0.0.1:3001:3000"
       entrypoint: docker/entrypoints/rails.sh
       command: ["bundle", "exec", "rails", "s", "-p", "3000", "-b", "0.0.0.0"]
       restart: always

     sidekiq:
       <<: *base
       depends_on:
         postgres:
           condition: service_healthy
         redis:
           condition: service_started
       command: ["bundle", "exec", "sidekiq", "-C", "config/sidekiq.yml"]
       restart: always

     postgres:
       image: pgvector/pgvector:pg16
       restart: always
       environment:
         POSTGRES_DB: ${POSTGRES_DATABASE:-chatwoot_production}
         POSTGRES_USER: ${POSTGRES_USERNAME:-postgres}
         POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
       volumes:
         - postgres_data:/var/lib/postgresql/data
       healthcheck:
         test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USERNAME:-postgres} -d ${POSTGRES_DATABASE:-chatwoot_production}"]
         interval: 5s
         timeout: 5s
         retries: 20

     redis:
       image: redis:alpine
       restart: always
       command: ["sh", "-c", "redis-server --requirepass \"$REDIS_PASSWORD\""]
       env_file: .env
       volumes:
         - redis_data:/data

     mailhog:
       image: mailhog/mailhog:latest
       restart: always
       ports:
         - "127.0.0.1:8025:8025"

   volumes:
     storage_data:
     postgres_data:
     redis_data:
   ```

### Step 5B: Prepare Database & Start Chatwoot
```powershell
cd D:\chatwoot
docker compose run --rm rails bundle exec rails db:chatwoot_prepare
docker compose up -d
```
Wait ~20 seconds, then open **http://localhost:3001** and sign up for your local Chatwoot admin account.

### Step 5C: Connect Chatwoot Inboxes & Bot
1. **Website Inbox:** In Chatwoot, create a **Website** inbox (`Bazm Website`, URL `http://localhost:3000`). Copy its **Website Token** into `client/.env`:
   ```env
   VITE_CHAT_PROVIDER=chatwoot
   VITE_CHATWOOT_BASE_URL=http://localhost:3001
   VITE_CHATWOOT_WEBSITE_TOKEN=<paste-website-token>
   ```
2. **Agent Bot (Website AI):** Create an Agent Bot (`Bazm Assistant`) with outgoing URL:
   ```
   http://host.docker.internal:5000/api/chatwoot/webhook?token=<your-CHATWOOT_WEBHOOK_SECRET>
   ```
   Attach it to the `Bazm Website` inbox and paste the bot's access token into `CHATWOOT_BOT_TOKEN` in `server/.env`.
3. **WhatsApp API Inbox (for Step 6):** Create an **API** inbox named `Bazm WhatsApp` with Webhook URL:
   ```
   http://host.docker.internal:5000/api/whatsapp/chatwoot-outbound?token=<your-WHATSAPP_WEBHOOK_SECRET>
   ```
   Save its Inbox ID (`CHATWOOT_WHATSAPP_INBOX_ID`), your Account ID (`CHATWOOT_ACCOUNT_ID`), and your Chatwoot Profile Access Token (`CHATWOOT_API_TOKEN`, found under Profile Settings → Access Token) into `server/.env`.
4. **Restart the Express server** (`Ctrl+C`, then `npm run dev`) so it loads the new `.env` values.

---

## 5. Optional Setup: WhatsApp Automation (WAHA + n8n)

### Step 6A: Create `D:\whatsapp-automation\docker-compose.yaml`
```yaml
services:
  waha:
    image: devlikeapro/waha:noweb
    container_name: bazm-waha
    restart: always
    ports:
      - "127.0.0.1:3002:3000"
    environment:
      WHATSAPP_DEFAULT_ENGINE: NOWEB
      WHATSAPP_API_KEY: bazm-waha-local-key
      WHATSAPP_HOOK_URL: http://n8n:5678/webhook/waha-incoming
      WHATSAPP_HOOK_EVENTS: message
      WAHA_DASHBOARD_ENABLED: "true"
      WAHA_DASHBOARD_USERNAME: admin
      WAHA_DASHBOARD_PASSWORD: bazm1234
      WHATSAPP_SWAGGER_ENABLED: "true"
      WHATSAPP_SWAGGER_USERNAME: admin
      WHATSAPP_SWAGGER_PASSWORD: bazm1234
    volumes:
      - waha_sessions:/app/.sessions
    extra_hosts:
      - "host.docker.internal:host-gateway"

  n8n:
    image: n8nio/n8n:latest
    container_name: bazm-n8n
    restart: always
    ports:
      - "127.0.0.1:5678:5678"
    environment:
      N8N_HOST: localhost
      N8N_PORT: 5678
      N8N_PROTOCOL: http
      WEBHOOK_URL: http://n8n:5678/
      GENERIC_TIMEZONE: Asia/Karachi
    volumes:
      - n8n_data:/home/node/.n8n
    extra_hosts:
      - "host.docker.internal:host-gateway"

volumes:
  waha_sessions:
  n8n_data:
```

Start both containers:
```powershell
cd D:\whatsapp-automation
docker compose up -d
```

### Step 6B: Link Your WhatsApp Account in WAHA
1. Open **http://localhost:3002/dashboard** and log in with `admin` / `bazm1234`.
2. In the dashboard's worker/connection settings, enter API URL `http://localhost:3002` and API Key `bazm-waha-local-key`.
3. Create/start the **`default`** session with **no session webhooks** (`webhooks: []`) — `WHATSAPP_HOOK_URL` is already configured globally, so adding a second webhook would duplicate messages.
4. Click the QR icon on `default` and scan it from WhatsApp on your phone (**Linked Devices → Link a Device**).

### Step 6C: Import & Activate the n8n Workflow
1. Open **http://localhost:5678** and complete the quick local setup.
2. Click **Add workflow → ⋮ → Import from File** and select `server/integrations/n8n/whatsapp-waha-chatwoot.workflow.json`.
3. Open the **Bazm Express Order Bot** node, replace `REPLACE_WITH_WHATSAPP_WEBHOOK_SECRET` in its `X-WhatsApp-Secret` header with your `WHATSAPP_WEBHOOK_SECRET` from `server/.env`.
4. Save and toggle the workflow **Active (ON)**.

---

## 6. Verifying Everything Works

### Quick Health URLs
- Frontend: http://localhost:3000
- Backend health: http://localhost:5000/api/health → `{"status":"ok"}`
- Chatwoot API: http://localhost:3001/api
- WAHA version: http://localhost:3002/api/server/version
- n8n health: http://localhost:5678/healthz → `{"status":"ok"}`

### Automated Test Suites
```powershell
# Client utility & security tests
cd client
npm test
npm run build

# Backend test suites
cd ..\server
node scripts/whatsapp-tests.js
node scripts/advisor-tests.js
node scripts/chatwoot-tests.js
node scripts/llm-fallback-tests.js
```

---

## 7. Common Troubleshooting

| Issue | Quick Fix |
|---|---|
| PowerShell says `npm.ps1 cannot be loaded` | Use `npm.cmd` instead of `npm` (e.g. `npm.cmd install`, `npm.cmd run dev`). |
| "Continue with Google" button doesn't show up | In `client/.env`, the variable **must** be named `VITE_GOOGLE_CLIENT_ID` (not `GOOGLE_CLIENT_ID`). |
| Changes in `server/.env` didn't take effect | `nodemon` does not watch `.env` files — stop the server (`Ctrl+C`) and run `npm run dev` again. |
| Chatwoot inbox looks empty even though the bot replied | Switch the filter at the top of Chatwoot's conversation list from **Open** to **Pending** (or **All**). Bot-handled chats stay in `Pending` until handed off to a human. |
| WAHA dashboard shows `401 Unauthorized` | Enter the API key `bazm-waha-local-key` inside the WAHA dashboard's worker/connection settings. |
| WAHA `default` session says `FAILED` before scanning | WhatsApp QR codes expire after ~2.5 minutes. Click **Restart** on the `default` session for a fresh QR. |
| Docker commands fail with `cannot find dockerDesktopLinuxEngine` | Open **Docker Desktop** from the Start Menu and wait until the bottom-left indicator shows **Engine running**. |

---

## 8. Project Structure & User Roles

```text
restaurant-management-system/
├── client/                  # React + Vite frontend (:3000)
│   └── src/
│       ├── components/      # Chat widgets, customization modal, icons
│       ├── context/         # AuthContext, CartContext
│       ├── pages/customer/  # Home, Checkout, Track, Feedback, Profile
│       ├── pages/admin/     # Dashboard, Orders, POS, Tables, Kitchen, Riders,
│       │                    # Menu, Inventory, Customers, Staff, Reports,
│       │                    # Feedback, Business Advisor (AiPanel), Settings
│       └── services/        # REST API helper + Socket.io client
└── server/                  # Node.js + Express backend (:5000)
    ├── models/              # 12 MongoDB Mongoose schemas
    ├── routes/              # REST API endpoints (auth, menu, orders, ai, whatsapp, etc.)
    ├── middleware/          # JWT auth, RBAC, Helmet/CORS, rate limiters, sanitizer
    ├── services/            # Chatbot, Business Advisor, Reversible Actions, WhatsApp Bot,
    │                        # Multi-LLM Failover, Reports, Socket.io, PDF Bills, Mailer
    ├── integrations/n8n/    # Ready-to-import n8n workflow JSONs
    └── scripts/             # Database seeder + automated test suites
```

**Built-in Roles:** `customer`, `waiter`, `kitchen`, `cashier`, `rider`, `manager`, and `admin` (owner).
