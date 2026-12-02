const { HttpError } = require('./error');

// Rejects MongoDB operator keys (starting with '$' or containing '.') recursively.
function hasUnsafeKey(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 10) return false;
  if (Array.isArray(obj)) return obj.some((item) => hasUnsafeKey(item, depth + 1));
  for (const key of Object.keys(obj)) {
    if (key.includes('$') || key.includes('.')) return true;
    if (hasUnsafeKey(obj[key], depth + 1)) return true;
  }
  return false;
}

const sanitizeInput = (req, res, next) => {
  if (hasUnsafeKey(req.body) || hasUnsafeKey(req.query) || hasUnsafeKey(req.params)) {
    return next(new HttpError(400, 'Invalid input characters in request'));
  }
  next();
};

module.exports = { sanitizeInput, hasUnsafeKey };
