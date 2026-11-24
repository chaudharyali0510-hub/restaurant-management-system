const router = require('express').Router();
const Category = require('../models/Category');
const MenuItem = require('../models/MenuItem');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const pick = (b) => ({ name: b.name, description: b.description, sortOrder: b.sortOrder });
const staff = [protect, authorize('manager')];

router.get('/', async (req, res, next) => {
  try {
    res.json(await Category.find().sort('sortOrder name'));
  } catch (e) {
    next(e);
  }
});

router.post('/', staff, async (req, res, next) => {
  try {
    res.status(201).json(await Category.create(pick(req.body)));
  } catch (e) {
    next(e);
  }
});

router.put('/:id', staff, async (req, res, next) => {
  try {
    const c = await Category.findByIdAndUpdate(req.params.id, pick(req.body), { returnDocument: 'after', runValidators: true });
    if (!c) throw new HttpError(404, 'Category not found');
    res.json(c);
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', staff, async (req, res, next) => {
  try {
    if (await MenuItem.exists({ category: req.params.id })) throw new HttpError(409, 'Category still has menu items');
    const c = await Category.findByIdAndDelete(req.params.id);
    if (!c) throw new HttpError(404, 'Category not found');
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;

