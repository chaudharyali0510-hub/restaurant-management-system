const mongoose = require('mongoose');

const ACTION_TYPES = [
  'toggle_menu_availability',
  'update_menu_price',
  'update_reorder_threshold',
  'restock_ingredient',
  'navigate',
];

const advisorActionSchema = new mongoose.Schema(
  {
    conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisorConversation', default: null, index: true },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ACTION_TYPES, required: true },
    label: { type: String, required: true, trim: true, maxlength: 140 },
    reason: { type: String, default: '', trim: true, maxlength: 300 },
    targetModel: { type: String, enum: ['MenuItem', 'Ingredient', null], default: null },
    targetId: { type: mongoose.Schema.Types.ObjectId, default: null },
    targetName: { type: String, default: '', trim: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['proposed', 'executed', 'undone'], default: 'proposed', index: true },
    previousState: { type: mongoose.Schema.Types.Mixed, default: null },
    newState: { type: mongoose.Schema.Types.Mixed, default: null },
    executedAt: { type: Date, default: null },
    undoneAt: { type: Date, default: null },
  },
  { timestamps: true }
);

advisorActionSchema.statics.ACTION_TYPES = ACTION_TYPES;

module.exports = mongoose.model('AdvisorAction', advisorActionSchema);
