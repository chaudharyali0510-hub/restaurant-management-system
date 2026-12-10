const router = require('express').Router();
const Ingredient = require('../models/Ingredient');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

router.use(protect, authorize('manager'));
const FIELDS = ['name', 'unit', 'quantity', 'reorderThreshold', 'costPerUnit', 'image', 'storageLocation', 'expiryDate'];
const pick = (b) => {
  const out = {};
  for (const k of FIELDS) {
    if (b[k] !== undefined) {
      if (k === 'expiryDate' && !b[k]) out[k] = null;
      else if (k === 'costPerUnit') out[k] = b[k] === '' || b[k] === null ? null : Number(b[k]);
      else out[k] = b[k];
    }
  }
  return out;
};

router.get('/', async (req, res, next) => {
  try {
    const all = await Ingredient.find().sort('name');
    const low = all.filter((i) => i.lowStock);
    const out = all.filter((i) => i.outOfStock);
    const exp = all.filter((i) => i.isExpired);
    res.json({
      items: all,
      summary: {
        total: all.length,
        lowStock: low.length,
        outOfStock: out.length,
        expired: exp.length,
        lowStockNames: low.map((i) => i.name),
      },
    });
  } catch (e) {
    next(e);
  }
});

router.post('/', async (req, res, next) => {
  try {
    res.status(201).json(await Ingredient.create(pick(req.body)));
  } catch (e) {
    next(e);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const i = await Ingredient.findByIdAndUpdate(req.params.id, pick(req.body), { returnDocument: 'after', runValidators: true });
    if (!i) throw new HttpError(404, 'Ingredient not found');
    res.json(i);
  } catch (e) {
    next(e);
  }
});

// Stock movement: positive = received, negative = used/wasted.
router.post('/:id/adjust', async (req, res, next) => {
  try {
    const delta = Number(req.body.delta);
    if (!Number.isFinite(delta) || delta === 0) throw new HttpError(400, 'delta must be a non-zero number');
    // Atomic: the guard and the $inc happen in one operation, so concurrent adjustments cannot drive stock negative.
    const i = await Ingredient.findOneAndUpdate(
      { _id: req.params.id, quantity: { $gte: delta < 0 ? -delta : 0 } },
      { $inc: { quantity: delta } },
      { returnDocument: 'after' }
    );
    if (!i) {
      if (!(await Ingredient.exists({ _id: req.params.id }))) throw new HttpError(404, 'Ingredient not found');
      throw new HttpError(400, 'Stock cannot go below zero');
    }
    res.json(i);
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const i = await Ingredient.findByIdAndDelete(req.params.id);
    if (!i) throw new HttpError(404, 'Ingredient not found');
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
