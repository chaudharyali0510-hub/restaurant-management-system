const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { HttpError } = require('./error');

const COOKIE_NAME = 'bazm_token';
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

const protect = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    let token = null;
    let viaCookie = false;

    if (header.startsWith('Bearer ')) {
      token = header.slice(7).trim();
    } else {
      token = parseCookie(req.headers.cookie, COOKIE_NAME);
      viaCookie = Boolean(token);
    }

    if (!token) throw new HttpError(401, 'Not authenticated');

    // CSRF protection for cookie-authenticated state-changing requests
    if (viaCookie && MUTATING.has(req.method)) {
      const xrw = req.headers['x-requested-with'];
      if (xrw !== 'XMLHttpRequest') {
        throw new HttpError(403, 'Missing CSRF protection header');
      }
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      throw new HttpError(401, 'Invalid or expired token');
    }

    const user = await User.findById(payload.id);
    if (!user || !user.isActive) throw new HttpError(401, 'Account not available');
    if ((payload.tv ?? 0) !== (user.tokenVersion || 0)) {
      throw new HttpError(401, 'Session revoked, please log in again');
    }

    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
};

// Backend-enforced RBAC. Admin always passes.
const authorize = (...roles) => (req, res, next) => {
  if (!req.user) return next(new HttpError(401, 'Not authenticated'));
  if (req.user.role === 'admin' || roles.includes(req.user.role)) return next();
  next(new HttpError(403, 'You do not have permission for this action'));
};

module.exports = { protect, authorize, COOKIE_NAME };
