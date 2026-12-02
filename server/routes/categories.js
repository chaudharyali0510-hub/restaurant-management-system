const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { publicReadLimiter } = require('../middleware/rateLimiters');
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

// NOTE: the upload rate limiter (uploadLimiter) is mounted in app.js BEFORE the 10mb body parser so oversized
// anonymous requests are throttled before they are buffered.

// Verify real file magic bytes (PNG, JPEG, WebP, GIF) before decoding.
function hasValidImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // GIF: 47 49 46 38 (GIF8)
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  return false;
}

// Safely remove an old local uploaded file inside UPLOAD_DIR (prevents path traversal).
function cleanupUpload(urlPath) {
  if (typeof urlPath !== 'string' || !urlPath.startsWith('/uploads/categories/')) return;
  const base = path.basename(urlPath);
  const full = path.resolve(UPLOAD_DIR, base);
  if (!full.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) return;
  fs.promises.unlink(full).catch(() => {});
}

router.get('/', publicReadLimiter, async (req, res, next) => {
  try {
    res.json(await Category.find().sort('sortOrder name'));
  } catch (e) {
    next(e);
  }
});

// Upload a category banner image: validates magic bytes, re-encodes via Sharp (strips EXIF/metadata), saves as WebP.
router.post('/upload', staff, async (req, res, next) => {
  try {
    const { dataUrl } = req.body;
    if (typeof dataUrl !== 'string') throw new HttpError(400, 'Image dataUrl is required');
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
    if (!match) throw new HttpError(400, 'Only PNG, JPG, WEBP, or GIF images are supported');
    const rawBuf = Buffer.from(match[2], 'base64');
    if (rawBuf.length > 8 * 1024 * 1024) throw new HttpError(400, 'Image must be under 8 MB');
    if (!hasValidImageMagicBytes(rawBuf)) {
      throw new HttpError(400, 'Invalid image file content (magic byte check failed)');
    }

    let safeBuf;
    try {
      safeBuf = await sharp(rawBuf, { limitInputPixels: 25_000_000 })
        .rotate()
        .resize({ width: 1600, withoutEnlargement: true })
        .webp({ quality: 86 })
        .toBuffer();
    } catch {
      throw new HttpError(400, 'Corrupted or unsupported image content');
    }

    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const filename = `cat-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.webp`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), safeBuf);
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
    const prev = await Category.findById(req.params.id);
    if (!prev) throw new HttpError(404, 'Category not found');
    const prevImage = prev.image;
    const c = await Category.findByIdAndUpdate(req.params.id, pick(req.body), { returnDocument: 'after', runValidators: true });
    if (prevImage && req.body.image !== undefined && prevImage !== c.image) {
      cleanupUpload(prevImage);
    }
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
    if (c.image) cleanupUpload(c.image);
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
