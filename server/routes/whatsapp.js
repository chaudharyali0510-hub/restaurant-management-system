const crypto = require('crypto');
const router = require('express').Router();
const { HttpError } = require('../middleware/error');
const { chatwootLimiter } = require('../middleware/rateLimiters');
const { handleWhatsAppMessage, handleChatwootOutbound } = require('../services/whatsappOrder');

function verifySecret(provided, expected = process.env.WHATSAPP_WEBHOOK_SECRET) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Called by n8n (or directly by WAHA) when a WhatsApp customer sends a message.
router.post('/message', chatwootLimiter, async (req, res, next) => {
  try {
    if (!process.env.WHATSAPP_WEBHOOK_SECRET) {
      throw new HttpError(503, 'WhatsApp automation secret is not configured');
    }
    const provided = req.get('x-whatsapp-secret') || (typeof req.query.token === 'string' ? req.query.token : '');
    if (!verifySecret(provided)) {
      throw new HttpError(401, 'Invalid WhatsApp webhook secret');
    }

    // Accept either flat { from, senderName, text } (from n8n) or raw WAHA webhook payload
    const body = req.body || {};
    const payload = body.payload || body;
    if (payload.fromMe === true) {
      return res.json({ ok: true, ignored: true });
    }

    const sessionName = String(body.session || payload.session || process.env.WAHA_SESSION || 'default').trim() || 'default';
    const chatId = payload.from || body.from || '';
    const phoneSource =
      body.phone ||
      payload._data?.key?.remoteJidAlt ||
      payload._data?.key?.participantAlt ||
      chatId;
    const senderName =
      payload._data?.pushName ||
      payload._data?.notifyName ||
      payload.senderName ||
      body.senderName ||
      '';
    const text = payload.body || payload.text || body.text || '';
    const messageId = body.messageId || payload.id || payload._data?.key?.id || body.id || '';

    if (!chatId || !String(text).trim()) {
      return res.json({ ok: true, ignored: true });
    }

    const result = await handleWhatsAppMessage({
      sessionName,
      chatId,
      from: phoneSource,
      senderName,
      text,
      messageId,
    });
    res.json({ ok: true, session: sessionName, chatId, ...result });
  } catch (e) {
    next(e);
  }
});

// Called by Chatwoot's "Bazm WhatsApp" API Inbox webhook when a human agent replies in Chatwoot.
router.post('/chatwoot-outbound', chatwootLimiter, async (req, res, next) => {
  try {
    if (!process.env.WHATSAPP_WEBHOOK_SECRET) {
      throw new HttpError(503, 'WhatsApp automation secret is not configured');
    }
    const provided = req.get('x-whatsapp-secret') || (typeof req.query.token === 'string' ? req.query.token : '');
    if (!verifySecret(provided)) {
      throw new HttpError(401, 'Invalid WhatsApp webhook secret');
    }
    const result = await handleChatwootOutbound(req.body);
    res.json({ ok: true, ...result });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
