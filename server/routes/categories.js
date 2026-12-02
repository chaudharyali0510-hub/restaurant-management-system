const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const router = require('express').Router();
const Category = require('../models/Category');
const MenuItem = require('../models/MenuItem');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');

const pick = (b) => ({
  name: b.name,
  description: b.description,
  ...(b.image !== undefined && { image: b.image }),
  sortOrder: b.sortOrder,
});
const staff = [protect, authorize('manager')];
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'categories');

router.get('/', async (req, res, next) => {
  try {
    res.json(await Category.find().sort('sortOrder name'));
  } catch (e) {
    next(e);
  }
});

// Upload a category banner image (base64 data URL -> saved in server/uploads/categories)
router.post('/upload', staff, async (req, res, next) => {
  try {
    const { dataUrl } = req.body;
    if (typeof dataUrl !== 'string') throw new HttpError(400, 'Image dataUrl is required');
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
    if (!match) throw new HttpError(400, 'Only PNG, JPG, WEBP, or GIF images are supported');
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 8 * 1024 * 1024) throw new HttpError(400, 'Image must be under 8 MB');

    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const filename = `cat-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buf);
    res.status(201).json({ url: `/uploads/categories/${filename}` });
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
