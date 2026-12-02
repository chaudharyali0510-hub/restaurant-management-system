const router = require('express').Router();
const User = require('../models/User');
const StaffRequest = require('../models/StaffRequest');
const { protect, authorize } = require('../middleware/auth');
const { HttpError } = require('../middleware/error');
const { audit } = require('../utils/audit');

const PROFILE = ['name', 'phone', 'role', 'isActive', 'position', 'hireDate', 'notes'];
const STAFF_ROLES = ['admin', 'manager', 'cashier', 'waiter', 'kitchen', 'rider'];

// ---- Staff change requests (Manager submits -> Admin approves/rejects) ----
router.get('/requests', protect, authorize('manager'), async (req, res, next) => {
  try {
    res.json(
      await StaffRequest.find()
        .populate('targetUser', 'name email role isActive')
        .populate('requestedBy', 'name role')
        .populate('reviewedBy', 'name role')
        .sort('-createdAt')
        .limit(100)
    );
  } catch (e) {
    next(e);
  }
});

router.post('/requests', protect, authorize('manager'), async (req, res, next) => {
  try {
    const { action, targetUser, payload = {}, reason } = req.body;
    if (!['add', 'role', 'deactivate', 'activate', 'delete'].includes(action)) {
      throw new HttpError(400, 'Invalid request action');
    }
    if (action === 'add') {
      if (!payload.name || !payload.email || !STAFF_ROLES.includes(payload.role)) {
        throw new HttpError(400, 'Name, email, and valid staff role are required to request adding staff');
      }
      if (await User.exists({ email: String(payload.email).toLowerCase().trim() })) {
        throw new HttpError(409, 'An account with this email already exists');
      }
    } else {
      const target = await User.findById(targetUser).catch(() => null);
      if (!target || target.role === 'customer') throw new HttpError(404, 'Target employee not found');
      if (action === 'role' && !STAFF_ROLES.includes(payload.role)) {
        throw new HttpError(400, 'Valid target role is required');
      }
    }
    const created = await StaffRequest.create({
      action,
      targetUser: action === 'add' ? undefined : targetUser,
      payload,
      reason,
      requestedBy: req.user._id,
    });
    res.status(201).json(created);
  } catch (e) {
    next(e);
  }
});

// Admin reviews (approves or rejects) a pending staff request.
router.patch('/requests/:id', protect, authorize(), async (req, res, next) => {
  try {
    const { decision, reviewNote, password } = req.body;
    if (!['approved', 'rejected'].includes(decision)) throw new HttpError(400, 'Decision must be approved or rejected');
    const sr = await StaffRequest.findById(req.params.id);
    if (!sr) throw new HttpError(404, 'Request not found');
    if (sr.status !== 'pending') throw new HttpError(409, 'Request has already been reviewed');

    if (decision === 'approved') {
      if (sr.action === 'add') {
        if (typeof password !== 'string' || password.length < 8) {
          throw new HttpError(400, 'Provide an initial password (min 8 characters) to approve adding staff');
        }
        await User.create({
          name: sr.payload.name,
          email: sr.payload.email,
          password,
          role: sr.payload.role,
          position: sr.payload.position,
          phone: sr.payload.phone,
        });
      } else {
        const target = await User.findById(sr.targetUser);
        if (!target) throw new HttpError(404, 'Target employee no longer exists');
        if (target.id === req.user.id && ['deactivate', 'delete'].includes(sr.action)) {
          throw new HttpError(400, 'You cannot deactivate or delete yourself');
        }
        if (sr.action === 'delete') await target.deleteOne();
        else if (sr.action === 'deactivate') { target.isActive = false; await target.save(); }
        else if (sr.action === 'activate') { target.isActive = true; await target.save(); }
        else if (sr.action === 'role') {
          if (target.id === req.user.id && sr.payload.role !== 'admin') throw new HttpError(400, 'You cannot demote yourself');
          target.role = sr.payload.role;
          await target.save();
        }
      }
    }

    sr.status = decision;
    sr.reviewedBy = req.user._id;
    sr.reviewNote = reviewNote;
    await sr.save();
    audit('admin.staff_request.reviewed', req, { requestId: String(sr._id), action: sr.action, decision });
    res.json(sr);
  } catch (e) {
    next(e);
  }
});

// ---- Employee directory (Manager = read-only, Admin = full CRUD) ----
router.get('/', protect, authorize('manager'), async (req, res, next) => {
  try {
    const filter = { role: { $ne: 'customer' } };
    if (req.query.role !== undefined) {
      if (typeof req.query.role !== 'string' || !STAFF_ROLES.includes(req.query.role)) {
        throw new HttpError(400, 'Invalid staff role filter');
      }
      filter.role = req.query.role;
    }
    if (req.query.active !== undefined) {
      if (req.query.active !== 'true' && req.query.active !== 'false') {
        throw new HttpError(400, 'Invalid active filter');
      }
      filter.isActive = req.query.active === 'true';
    }
    res.json(await User.find(filter).sort('name'));
  } catch (e) {
    next(e);
  }
});

// Creating accounts and changing roles/permissions is admin-only.
router.post('/', protect, authorize(), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const data = Object.fromEntries(PROFILE.filter((k) => req.body[k] !== undefined).map((k) => [k, req.body[k]]));
    const created = await User.create({ ...data, email, password });
    audit('admin.staff.created', req, { targetId: String(created._id), role: created.role });
    res.status(201).json(created);
  } catch (e) {
    next(e);
  }
});

router.put('/:id', protect, authorize(), async (req, res, next) => {
  try {
    const u = await User.findById(req.params.id);
    if (!u) throw new HttpError(404, 'Employee not found');
    if (u.id === req.user.id && (req.body.isActive === false || (req.body.role && req.body.role !== 'admin')))
      throw new HttpError(400, 'You cannot deactivate or demote yourself');
    const before = { role: u.role, isActive: u.isActive };
    PROFILE.forEach((k) => { if (req.body[k] !== undefined) u[k] = req.body[k]; });
    await u.save();
    if (u.role !== before.role) audit('admin.user.role_changed', req, { targetId: String(u._id), from: before.role, to: u.role });
    if (before.isActive && !u.isActive) audit('admin.user.deactivated', req, { targetId: String(u._id) });
    if (!before.isActive && u.isActive) audit('admin.user.reactivated', req, { targetId: String(u._id) });
    res.json(u);
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', protect, authorize(), async (req, res, next) => {
  try {
    if (req.params.id === req.user.id) throw new HttpError(400, 'You cannot delete yourself');
    const u = await User.findByIdAndDelete(req.params.id);
    if (!u) throw new HttpError(404, 'Employee not found');
    audit('admin.user.deleted', req, { targetId: String(u._id), role: u.role });
    res.json({ message: 'Deleted' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
