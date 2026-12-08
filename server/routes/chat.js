const router = require('express').Router();
const { HttpError } = require('../middleware/error');
const { chatLimiter } = require('../middleware/rateLimiters');
const { chat } = require('../services/chatbot');

const MAX_MESSAGE = 500;
const MAX_HISTORY = 8;
const MAX_HISTORY_TEXT = 600;
const MAX_CART_LINES = 50;

// Public customer chatbot. Stateless: the browser keeps the conversation (sessionStorage) and sends
// only the last few turns. Nothing is stored server-side.
router.post('/', chatLimiter, async (req, res, next) => {
  try {
    const { message, history, cart } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) throw new HttpError(400, 'Please type a message');
    if (message.length > MAX_MESSAGE) throw new HttpError(400, `Message is too long (max ${MAX_MESSAGE} characters)`);

    const cleanHistory = (Array.isArray(history) ? history : [])
      .slice(-MAX_HISTORY)
      .filter((h) => h && (h.role === 'user' || h.role === 'bot') && typeof h.text === 'string' && h.text.trim())
      .map((h) => ({ role: h.role, text: h.text.trim().slice(0, MAX_HISTORY_TEXT) }));

    const cleanCart = (Array.isArray(cart) ? cart : [])
      .slice(0, MAX_CART_LINES)
      .filter((l) => l && typeof l === 'object' && typeof l.menuItem === 'string')
      .map((l) => ({
        menuItem: l.menuItem,
        portion: typeof l.portion === 'string' ? l.portion.slice(0, 100) : undefined,
        quantity: Number(l.quantity),
      }));

    res.json(await chat({ message: message.trim(), history: cleanHistory, cart: cleanCart }));
  } catch (e) {
    next(e);
  }
});

module.exports = router;
