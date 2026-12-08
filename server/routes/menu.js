const mongoose = require('mongoose');
const router = require('express').Router();
const MenuItem = require('../models/MenuItem');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { publicReadLimiter } = require('../middleware/rateLimiters');

const FIELDS = ['name', 'description', 'price', 'calories', 'image', 'category', 'isAvailable', 'ingredients', 'portions', 'addons'];
const pick = (b) => {
  const data = Object.fromEntries(FIELDS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
  if (Array.isArray(data.portions) && data.portions.length > 0 && (!data.price || Number(data.price) <= 0)) {
    data.price = Math.min(...data.portions.map((p) => Number(p.price) || 0));
  }
  return data;
};
const staff = [protect, authorize('manager')];
const runMiddleware = (fn, req, res) => new Promise((resolve, reject) => fn(req, res, (e) => (e ? reject(e) : resolve())));

// Public menu: same data the POS uses.
// ?all=true requires manager/admin authorization and includes unavailable items & internal recipe ingredients.
router.get('/', publicReadLimiter, async (req, res, next) => {
  try {
    let filter = { isAvailable: true };
    let includeInternal = false;

    if (req.query.all !== undefined) {
      if (req.query.all !== 'true' && req.query.all !== 'false') {
        throw new HttpError(400, 'Invalid all query parameter');
      }
      if (req.query.all === 'true') {
        await runMiddleware(protect, req, res);
        await runMiddleware(authorize('manager'), req, res);
        filter = {};
        includeInternal = true;
      }
    }

    if (req.query.category !== undefined) {
      if (typeof req.query.category !== 'string' || !mongoose.isValidObjectId(req.query.category)) {
        throw new HttpError(400, 'Invalid category filter');
      }
      filter.category = req.query.category;
    }

    const docs = await MenuItem.find(filter)
      .populate('category', 'name')
      .populate('ingredients.ingredient', 'name unit quantity expiryDate')
      .sort('name');
    const now = new Date();
    const withStock = docs.map((d) => {
      const obj = d.toObject();
      const missing = (obj.ingredients || []).some(
        (r) =>
          !r.ingredient ||
          r.ingredient.quantity <= 0 ||
          r.ingredient.quantity < r.quantity ||
          (r.ingredient.expiryDate && new Date(r.ingredient.expiryDate) < now)
      );
      if (!includeInternal) {
        delete obj.ingredients;
      }
      return { ...obj, inStock: !missing };
    });
    res.json(withStock);
  } catch (e) {
    next(e);
  }
});

router.post('/', staff, async (req, res, next) => {
  try {
    res.status(201).json(await MenuItem.create(pick(req.body)));
  } catch (e) {
    next(e);
  }
});

router.put('/:id', staff, async (req, res, next) => {
  try {
    const item = await MenuItem.findByIdAndUpdate(req.params.id, pick(req.body), { returnDocument: 'after', runValidators: true });
    if (!item) throw new HttpError(404, 'Item not found');
    res.json(item);
  } catch (e) {
    next(e);
  }
});

router.patch('/:id/availability', staff, async (req, res, next) => {
  try {
    const item = await MenuItem.findById(req.params.id);
    if (!item) throw new HttpError(404, 'Item not found');
    item.isAvailable = !item.isAvailable;
    await item.save();
    res.json(item);
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', staff, async (req, res, next) => {
  try {
    const item = await MenuItem.findByIdAndDelete(req.params.id);
    if (!item) throw new HttpError(404, 'Item not found');
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
