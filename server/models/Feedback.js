const mongoose = require('mongoose');

const POSITIVE_TAGS = [
  'great_taste',
  'fresh_food',
  'fast_service',
  'friendly_staff',
  'great_ambience',
  'good_value',
];

const NEGATIVE_TAGS = [
  'slow_service',
  'cold_food',
  'small_portion',
  'too_salty_spicy',
  'cleanliness',
  'overpriced',
];

const FEEDBACK_TAGS = [...POSITIVE_TAGS, ...NEGATIVE_TAGS];

const feedbackSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true, index: true },
    orderReference: { type: String, required: true, trim: true },
    table: { type: mongoose.Schema.Types.ObjectId, ref: 'Table' },
    tableNumber: { type: String, trim: true },
    waiter: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    overallRating: { type: Number, required: true, min: 1, max: 5 },
    ratings: {
      food: { type: Number, min: 1, max: 5 },
      service: { type: Number, min: 1, max: 5 },
      ambience: { type: Number, min: 1, max: 5 },
    },
    tags: [{ type: String, enum: FEEDBACK_TAGS }],
    itemRatings: [
      {
        menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
        name: { type: String, required: true, trim: true },
        sentiment: { type: String, enum: ['up', 'down'], required: true },
      },
    ],
    comment: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

feedbackSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Feedback', feedbackSchema);
module.exports.FEEDBACK_TAGS = FEEDBACK_TAGS;
module.exports.POSITIVE_TAGS = POSITIVE_TAGS;
module.exports.NEGATIVE_TAGS = NEGATIVE_TAGS;
