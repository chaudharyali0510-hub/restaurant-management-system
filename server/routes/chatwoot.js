const router = require('express').Router();
const { HttpError } = require('../middleware/error');
const { chatwootLimiter } = require('../middleware/rateLimiters');
const { verifyWebhookToken, shouldHandleEvent, handleWebhookEvent } = require('../services/chatwoot');

// Chatwoot Agent Bot webhook endpoint.
// Configure the Agent Bot's outgoing URL in Chatwoot as:
//   http://host.docker.internal:5000/api/chatwoot/webhook?token=<CHATWOOT_WEBHOOK_SECRET>
router.post('/webhook', chatwootLimiter, (req, res, next) => {
  try {
    if (!process.env.CHATWOOT_WEBHOOK_SECRET) {
      throw new HttpError(503, 'Chatwoot webhook is not configured');
    }

    const token = req.get('x-chatwoot-token') || (typeof req.query.token === 'string' ? req.query.token : '');
    if (!verifyWebhookToken(token)) {
      throw new HttpError(401, 'Invalid Chatwoot webhook token');
    }

    const payload = req.body;
    if (!shouldHandleEvent(payload)) {
      return res.json({ ok: true, ignored: true });
    }

    // Acknowledge immediately so Chatwoot's Sidekiq job doesn't time out waiting for Gemini.
    res.json({ ok: true, accepted: true });

    handleWebhookEvent(payload).catch((err) => {
      console.error('[chatwoot] Failed to process webhook event:', err.message);
    });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
