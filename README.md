# Restaurant Management System

AI-powered, unified restaurant operations platform (MERN). Source plan: `../Proposal/Restaurant_Management_System_Roadmap.docx` (14-day roadmap).

## Quick start (local)
Prerequisites: Node 20+, MongoDB running on `localhost:27017`.

```powershell
cd server; copy .env.example .env   # then edit JWT_SECRET
npm install; npm run seed            # creates admin + sample menu
npm run dev                          # API on :5000

cd ../client; npm install; npm start # site on :3000
```
Default admin (from `.env`): `admin@restaurant.local` / `ChangeMe123!` — **change it**.
Test the API: `cd server; npm test` (uses a throwaway DB `rms-smoke-test`).

## Milestones (from the roadmap)
| Day | Milestone | Status |
|---|---|---|
| 1 | Setup: React + Express + MongoDB connected | Done |
| 2 | Auth (JWT, bcrypt) + role middleware, admin seed | Done (API tested); role-based dashboard UI |
| 3 | Menu & categories CRUD, availability toggle | Done (API tested); image = URL only |
| 4 | Public website: home, menu, categories, responsive | Done (browser-tested) |
| 5 | Cart + checkout | Done (browser-tested) |
| 6 | Order API: server-side price/availability validation, reference, admin view + status | Done (API tested) |
| 7 | Integration testing + demo (**50% target**) | Done: browser E2E passed |
| 8 | POS: dine-in/takeaway, bills, payments, history | API tested (24 checks); POS + Bill UI built, not browser-tested; no item-edit UI yet |
| 9 | Tables + waiter workflow | API tested (33 checks total); Tables tab + POS table picker built, not browser-tested |
| 10 | Kitchen display | API tested (42 checks total); Kitchen tab built (auto-refresh 5s), not browser-tested |
| 11 | Inventory, customers, employees | API tested (57 checks total); Inventory/Customers/Staff tabs built, not browser-tested. Ingredient-to-menu linking is API-only (no UI yet) |
| 12 | Reports, AI assistant, n8n | API tested (67 checks total); Reports & AI (STUB) tabs built, n8n webhook + workflow JSON ready, not browser-tested |
| 13 | WhatsApp (live API or labelled prototype) | Pending |
| 14 | Final testing, polish, docs, demo | Pending |

## Structure
`server/` Express API (`routes`, `models`, `middleware`, `scripts`) · `client/` React app (`pages/customer`, `pages/admin`, `context`, `services`).

## Rules (from the roadmap)
Server validates prices/availability/permissions; RBAC enforced on backend; one shared order workflow for all channels; AI must use real data with human approval for consequential actions.





