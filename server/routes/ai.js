const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const assistant = require('../services/assistant');

router.post('/ask', protect, authorize('manager'), async (req, res, next) => {
  try {
    const { question } = req.body;
    if (typeof question !== 'string' || !question.trim() || question.length > 300) throw new HttpError(400, 'Provide a question (max 300 characters)');
    const result = await assistant.answer(question);
    res.json({ stub: true, provider: 'rule-based stub (no LLM connected)', question, ...result });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
