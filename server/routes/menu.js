const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const mongoose = require('mongoose');
const router = require('express').Router();
const MenuItem = require('../models/MenuItem');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { publicReadLimiter } = require('../middleware/rateLimiters');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'menu');

function hasValidImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  return false;
}

function cleanupUpload(urlPath) {
  if (typeof urlPath !== 'string' || !urlPath.startsWith('/uploads/menu/')) return;
  const base = path.basename(urlPath);
  const full = path.resolve(UPLOAD_DIR, base);
  if (!full.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) return;
  fs.promises.unlink(full).catch(() => {});
}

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
      .populate('portions.ingredients.ingredient', 'name unit quantity expiryDate')
      .sort('name');
    const now = new Date();
    const isIngredientMissing = (r) =>
      !r.ingredient ||
      r.ingredient.quantity <= 0 ||
      r.ingredient.quantity < r.quantity ||
      (r.ingredient.expiryDate && new Date(r.ingredient.expiryDate) < now);

    const withStock = docs.map((d) => {
      const obj = d.toObject();
      const dishMissing = (obj.ingredients || []).some(isIngredientMissing);
      const portionMissing = (obj.portions || []).some((p) => (p.ingredients || []).some(isIngredientMissing));
      if (!includeInternal) {
        delete obj.ingredients;
        if (Array.isArray(obj.portions)) {
          obj.portions = obj.portions.map(({ ingredients, ...rest }) => rest);
        }
        // Customers should never be blocked or shown "Out of Stock" due to internal ingredient stock.
        return { ...obj, inStock: true };
      }
      return { ...obj, inStock: !(dishMissing || portionMissing) };
    });
    res.json(withStock);
  } catch (e) {
    next(e);
  }
});

// Upload a dish photo: validates magic bytes, re-encodes via Sharp (strips EXIF), saves as WebP.
router.post('/upload', staff, async (req, res, next) => {
  try {
    const { dataUrl } = req.body;
    if (typeof dataUrl !== 'string') throw new HttpError(400, 'Image dataUrl is required');
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
    if (!match) throw new HttpError(400, 'Only PNG, JPG, WEBP, or GIF images are supported');
    const rawBuf = Buffer.from(match[2], 'base64');
    if (rawBuf.length > 5 * 1024 * 1024) throw new HttpError(400, 'Image must be under 5 MB');
    if (!hasValidImageMagicBytes(rawBuf)) {
      throw new HttpError(400, 'Invalid image file content (magic byte check failed)');
    }

    let safeBuf;
    try {
      safeBuf = await sharp(rawBuf, { limitInputPixels: 25_000_000 })
        .rotate()
        .resize({ width: 1200, withoutEnlargement: true })
        .webp({ quality: 86 })
        .toBuffer();
    } catch {
      throw new HttpError(400, 'Corrupted or unsupported image content');
    }

    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const filename = `dish-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.webp`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), safeBuf);
    res.status(201).json({ url: `/uploads/menu/${filename}` });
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
    const prev = await MenuItem.findById(req.params.id);
    if (!prev) throw new HttpError(404, 'Item not found');
    const prevImage = prev.image;
    const item = await MenuItem.findByIdAndUpdate(req.params.id, pick(req.body), { returnDocument: 'after', runValidators: true });
    if (prevImage && req.body.image !== undefined && prevImage !== item.image) {
      cleanupUpload(prevImage);
    }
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
    if (item.image) cleanupUpload(item.image);
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
