const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { HttpError } = require('./error');

const protect = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) throw new HttpError(401, 'Not authenticated');
    let payload;
    try {
      payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    } catch {
      throw new HttpError(401, 'Invalid or expired token');
    }
    const user = await User.findById(payload.id);
    if (!user || !user.isActive) throw new HttpError(401, 'Account not available');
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

module.exports = { protect, authorize };
