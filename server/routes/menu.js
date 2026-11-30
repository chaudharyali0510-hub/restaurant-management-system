const router = require('express').Router();
const MenuItem = require('../models/MenuItem');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const FIELDS = ['name', 'description', 'price', 'image', 'category', 'isAvailable', 'ingredients', 'portions', 'addons'];
const pick = (b) => {
  const data = Object.fromEntries(FIELDS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
  if (Array.isArray(data.portions) && data.portions.length > 0 && (!data.price || Number(data.price) <= 0)) {
    data.price = Math.min(...data.portions.map((p) => Number(p.price) || 0));
  }
  return data;
};
const staff = [protect, authorize('manager')];

// Public menu: same data the POS uses. ?all=true (staff only) includes unavailable items.
router.get('/', async (req, res, next) => {
  try {
    let filter = { isAvailable: true };
    if (req.query.all === 'true') {
      await new Promise((resolve, reject) => protect(req, res, (e) => (e ? reject(e) : resolve())));
      filter = {};
    }
    if (req.query.category) filter.category = req.query.category;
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


