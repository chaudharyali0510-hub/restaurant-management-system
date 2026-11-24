const router = require('express').Router();
const Table = require('../models/Table');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const floor = [protect, authorize('manager', 'cashier', 'waiter')];
const manage = [protect, authorize('manager')];

router.get('/', floor, async (req, res, next) => {
  try {
    res.json(await Table.find().populate('currentOrder', 'reference status total').sort('number'));
  } catch (e) {
    next(e);
  }
});

router.post('/', manage, async (req, res, next) => {
  try {
    res.status(201).json(await Table.create({ number: req.body.number, seats: req.body.seats }));
  } catch (e) {
    next(e);
  }
});

router.put('/:id', manage, async (req, res, next) => {
  try {
    const t = await Table.findByIdAndUpdate(req.params.id, { number: req.body.number, seats: req.body.seats }, { returnDocument: 'after', runValidators: true, omitUndefined: true });
    if (!t) throw new HttpError(404, 'Table not found');
    res.json(t);
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', manage, async (req, res, next) => {
  try {
    const t = await Table.findById(req.params.id);
    if (!t) throw new HttpError(404, 'Table not found');
    if (t.status === 'occupied') throw new HttpError(409, 'Table is in use');
    await t.deleteOne();
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

// Manual status change: available <-> reserved. Occupied is controlled by orders.
router.patch('/:id/status', floor, async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['available', 'reserved'].includes(status)) throw new HttpError(400, 'Status must be available or reserved');
    const t = await Table.findById(req.params.id);
    if (!t) throw new HttpError(404, 'Table not found');
    if (t.status === 'occupied') throw new HttpError(409, 'Table has an open order; complete or cancel it first');
    t.status = status;
    await t.save();
    res.json(t);
  } catch (e) {
    next(e);
  }
});

module.exports = router;

