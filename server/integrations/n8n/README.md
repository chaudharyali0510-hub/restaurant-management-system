# BAZM -> n8n Outbound Order Notification

When an order is created, `server/integrations/n8n/notify.js` sends a signed `POST` request to `N8N_WEBHOOK_URL` (no-op if unset).

## Authentication (HMAC-SHA256 + Replay Protection)

Every outbound request includes:
- `X-Bazm-Event`: `order.created`
- `X-Bazm-Timestamp`: Unix epoch seconds (10 digits)
- `X-Bazm-Signature`: `sha256=<hex HMAC-SHA256 of "${timestamp}.${rawBody}" using N8N_WEBHOOK_SECRET>`

The workflow template in `order-notification.workflow.json` verifies the timestamp (within ±300 seconds) and compares the HMAC in constant time (`crypto.timingSafeEqual`) before forwarding the notification.

## Configuration

1. Generate a shared secret (minimum 32 characters):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Set `N8N_WEBHOOK_URL` (HTTPS required in production) and `N8N_WEBHOOK_SECRET` in `server/.env`.
3. Import `order-notification.workflow.json` into n8n and configure the n8n host with:
   - `N8N_WEBHOOK_SECRET=<same secret>`
   - `NODE_FUNCTION_ALLOW_BUILTIN=crypto`
   - `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`
