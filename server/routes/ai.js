const router = require('express').Router();
const mongoose = require('mongoose');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { aiLimiter } = require('../middleware/rateLimiters');
const assistant = require('../services/assistant');
const advisorActions = require('../services/advisorActions');
const AdvisorConversation = require('../models/AdvisorConversation');
const AdvisorAction = require('../models/AdvisorAction');

// All Business Advisor endpoints are strictly Admin-only.
router.use(protect, authorize('admin'));

// Auto-loaded Daily Executive Briefing (cached 20 min; pass ?force=1 to regenerate)
router.get('/briefing', async (req, res, next) => {
  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const brief = await assistant.generateBriefing({ force });
    let actions = [];
    if (brief.cached && brief.generatedAt) {
      actions = await AdvisorAction.find({
        adminId: req.user._id,
        conversationId: null,
        createdAt: { $gte: new Date(brief.generatedAt) },
      })
        .sort('createdAt')
        .lean();
    }
    if (!actions.length && Array.isArray(brief.proposedActions) && brief.proposedActions.length) {
      actions = await advisorActions.validateAndCreateActions(brief.proposedActions, {
        conversationId: null,
        adminId: req.user._id,
      });
    }
    res.json({ ...brief, actions });
  } catch (e) {
    next(e);
  }
});

// List saved admin advisor conversations
router.get('/conversations', async (req, res, next) => {
  try {
    const list = await AdvisorConversation.find({ adminId: req.user._id })
      .select('title timeframe updatedAt createdAt messages')
      .sort('-updatedAt')
      .limit(25)
      .lean();
    res.json(
      list.map((c) => ({
        _id: c._id,
        title: c.title,
        timeframe: c.timeframe,
        messageCount: (c.messages || []).length,
        updatedAt: c.updatedAt,
        createdAt: c.createdAt,
      }))
    );
  } catch (e) {
    next(e);
  }
});

// Get one conversation with populated AdvisorAction states
router.get('/conversations/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid conversation ID');
    const convo = await AdvisorConversation.findOne({ _id: req.params.id, adminId: req.user._id })
      .populate('messages.actionIds')
      .lean();
    if (!convo) throw new HttpError(404, 'Conversation not found');
    res.json(convo);
  } catch (e) {
    next(e);
  }
});

// Delete a saved conversation (keeps executed/undone actions in action log)
router.delete('/conversations/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(400, 'Invalid conversation ID');
    const convo = await AdvisorConversation.findOneAndDelete({ _id: req.params.id, adminId: req.user._id });
    if (!convo) throw new HttpError(404, 'Conversation not found');
    await AdvisorAction.deleteMany({ conversationId: convo._id, status: 'proposed' });
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

// Ask the Business Advisor (persists multi-turn chat + creates validated reversible actions)
router.post('/ask', aiLimiter, async (req, res, next) => {
  try {
    const { question, conversationId, timeframe = '7d' } = req.body;
    if (typeof question !== 'string' || !question.trim() || question.length > 500) {
      throw new HttpError(400, 'Provide a question (max 500 characters)');
    }
    const cleanQ = question.trim();
    const tf = ['today', '7d', '30d'].includes(timeframe) ? timeframe : '7d';

    let convo = null;
    if (conversationId) {
      if (!mongoose.isValidObjectId(conversationId)) throw new HttpError(400, 'Invalid conversation ID');
      convo = await AdvisorConversation.findOne({ _id: conversationId, adminId: req.user._id });
      if (!convo) throw new HttpError(404, 'Conversation not found');
    } else {
      convo = await AdvisorConversation.create({
        adminId: req.user._id,
        title: cleanQ.slice(0, 72),
        timeframe: tf,
        messages: [],
      });
    }

    const history = convo.messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    const result = await assistant.askAdvisor({ question: cleanQ, history, timeframe: tf });

    const createdActions = await advisorActions.validateAndCreateActions(result.proposedActions, {
      conversationId: convo._id,
      adminId: req.user._id,
    });

    convo.timeframe = tf;
    convo.messages.push({ role: 'user', text: cleanQ });
    convo.messages.push({
      role: 'assistant',
      text: result.reply || result.text,
      mode: result.mode,
      model: result.model || '',
      highlights: result.highlights || [],
      followUps: result.followUps || [],
      actionIds: createdActions.map((a) => a._id),
    });
    await convo.save();

    res.json({
      conversationId: convo._id,
      title: convo.title,
      timeframe: convo.timeframe,
      question: cleanQ,
      ...result,
      actions: createdActions,
    });
  } catch (e) {
    next(e);
  }
});

// Recent executed / undone advisor actions (for cross-session undo log)
router.get('/actions', async (req, res, next) => {
  try {
    const actions = await AdvisorAction.find({
      adminId: req.user._id,
      status: { $in: ['executed', 'undone'] },
    })
      .sort('-executedAt')
      .limit(20)
      .lean();
    res.json(actions);
  } catch (e) {
    next(e);
  }
});

// Approve & Execute a proposed advisor action (captures pre-change snapshot for Undo)
router.post('/actions/:id/execute', async (req, res, next) => {
  try {
    const action = await advisorActions.executeAction(req.params.id, req);
    assistant.invalidateCache();
    res.json(action);
  } catch (e) {
    next(e);
  }
});

// Undo a previously executed advisor action (restores exact pre-change snapshot)
router.post('/actions/:id/undo', async (req, res, next) => {
  try {
    const action = await advisorActions.undoAction(req.params.id, req);
    assistant.invalidateCache();
    res.json(action);
  } catch (e) {
    next(e);
  }
});

module.exports = router;
