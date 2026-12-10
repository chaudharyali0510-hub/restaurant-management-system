const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    text: { type: String, required: true },
    mode: { type: String, enum: ['ai', 'fallback', null], default: null },
    model: { type: String, default: '' },
    highlights: [{ label: String, value: String, tone: { type: String, default: 'neutral' } }],
    followUps: [String],
    actionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AdvisorAction' }],
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const advisorConversationSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, default: 'New Advisor Chat', trim: true, maxlength: 80 },
    timeframe: { type: String, enum: ['today', '7d', '30d'], default: '7d' },
    messages: [messageSchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model('AdvisorConversation', advisorConversationSchema);
