const mongoose = require('mongoose');
const AdvisorAction = require('../models/AdvisorAction');
const MenuItem = require('../models/MenuItem');
const Ingredient = require('../models/Ingredient');
const { HttpError } = require('../middleware/error');
const { audit } = require('../utils/audit');

const ALLOWED_TABS = new Set(['Orders', 'Menu', 'Inventory', 'Feedback', 'Reports', 'Staff', 'Tables', 'Riders', 'Settings']);
const MAX_ACTIONS_PER_REPLY = 4;

const escapeRegex = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function findTarget(Model, targetId, targetName) {
  if (targetId && mongoose.isValidObjectId(targetId)) {
    const byId = await Model.findById(targetId);
    if (byId) return byId;
  }
  if (targetName && typeof targetName === 'string' && targetName.trim()) {
    return Model.findOne({ name: new RegExp(`^${escapeRegex(targetName.trim())}$`, 'i') });
  }
  return null;
}

async function validateAndCreateActions(rawActions, { conversationId = null, adminId }) {
  if (!Array.isArray(rawActions) || !rawActions.length || !adminId) return [];
  const created = [];

  for (const raw of rawActions.slice(0, MAX_ACTIONS_PER_REPLY)) {
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || '').trim();
    if (!AdvisorAction.ACTION_TYPES.includes(type)) continue;

    const reason = String(raw.reason || raw.note || '').trim().slice(0, 300);
    const p = raw.payload && typeof raw.payload === 'object' ? raw.payload : {};

    if (type === 'navigate') {
      const tab = String(p.tab || raw.tab || '').trim();
      if (!ALLOWED_TABS.has(tab)) continue;
      const label = String(raw.label || `Open ${tab}`).trim().slice(0, 140);
      created.push(
        await AdvisorAction.create({
          conversationId,
          adminId,
          type,
          label,
          reason,
          targetModel: null,
          targetId: null,
          targetName: tab,
          payload: { tab },
          status: 'proposed',
        })
      );
      continue;
    }

    if (type === 'toggle_menu_availability') {
      const item = await findTarget(MenuItem, raw.targetId, raw.targetName || raw.item);
      if (!item) continue;
      const isAvailable = typeof p.isAvailable === 'boolean' ? p.isAvailable : !item.isAvailable;
      if (item.isAvailable === isAvailable) continue;
      const label =
        String(raw.label || `${isAvailable ? 'Enable' : 'Disable'} "${item.name}" on menu`).trim().slice(0, 140);
      created.push(
        await AdvisorAction.create({
          conversationId,
          adminId,
          type,
          label,
          reason,
          targetModel: 'MenuItem',
          targetId: item._id,
          targetName: item.name,
          payload: { isAvailable },
          status: 'proposed',
        })
      );
      continue;
    }

    if (type === 'update_menu_price') {
      const item = await findTarget(MenuItem, raw.targetId, raw.targetName || raw.item);
      if (!item) continue;
      const price = Math.round(Number(p.price));
      if (!Number.isFinite(price) || price <= 0 || price > 100000 || price === item.price) continue;
      const label =
        String(raw.label || `Update "${item.name}" price: Rs. ${item.price} → Rs. ${price}`).trim().slice(0, 140);
      created.push(
        await AdvisorAction.create({
          conversationId,
          adminId,
          type,
          label,
          reason,
          targetModel: 'MenuItem',
          targetId: item._id,
          targetName: item.name,
          payload: { price },
          status: 'proposed',
        })
      );
      continue;
    }

    if (type === 'update_reorder_threshold') {
      const ing = await findTarget(Ingredient, raw.targetId, raw.targetName || raw.ingredient);
      if (!ing) continue;
      const reorderThreshold = Number(p.reorderThreshold);
      if (!Number.isFinite(reorderThreshold) || reorderThreshold < 0 || reorderThreshold > 100000 || reorderThreshold === ing.reorderThreshold) {
        continue;
      }
      const label =
        String(raw.label || `Set "${ing.name}" reorder threshold to ${reorderThreshold} ${ing.unit}`).trim().slice(0, 140);
      created.push(
        await AdvisorAction.create({
          conversationId,
          adminId,
          type,
          label,
          reason,
          targetModel: 'Ingredient',
          targetId: ing._id,
          targetName: ing.name,
          payload: { reorderThreshold },
          status: 'proposed',
        })
      );
      continue;
    }

    if (type === 'restock_ingredient') {
      const ing = await findTarget(Ingredient, raw.targetId, raw.targetName || raw.ingredient);
      if (!ing) continue;
      const addQuantity = Number(p.addQuantity ?? p.quantity);
      if (!Number.isFinite(addQuantity) || addQuantity <= 0 || addQuantity > 100000) continue;
      const label =
        String(raw.label || `Restock "${ing.name}" (+${addQuantity} ${ing.unit})`).trim().slice(0, 140);
      created.push(
        await AdvisorAction.create({
          conversationId,
          adminId,
          type,
          label,
          reason,
          targetModel: 'Ingredient',
          targetId: ing._id,
          targetName: ing.name,
          payload: { addQuantity },
          status: 'proposed',
        })
      );
    }
  }

  return created;
}

async function executeAction(actionId, req) {
  if (!mongoose.isValidObjectId(actionId)) throw new HttpError(400, 'Invalid action ID');
  const action = await AdvisorAction.findById(actionId);
  if (!action) throw new HttpError(404, 'Advisor action not found');
  if (action.type === 'navigate') throw new HttpError(400, 'Navigation actions do not require server execution');
  if (action.status !== 'proposed') throw new HttpError(409, `Action is already ${action.status}`);

  let previousState = null;
  let newState = null;

  if (action.type === 'toggle_menu_availability') {
    const item = await MenuItem.findById(action.targetId);
    if (!item) throw new HttpError(404, 'Target menu item no longer exists');
    previousState = { isAvailable: item.isAvailable };
    item.isAvailable = Boolean(action.payload.isAvailable);
    await item.save();
    newState = { isAvailable: item.isAvailable };
  } else if (action.type === 'update_menu_price') {
    const item = await MenuItem.findById(action.targetId);
    if (!item) throw new HttpError(404, 'Target menu item no longer exists');
    const price = Number(action.payload.price);
    if (!Number.isFinite(price) || price <= 0) throw new HttpError(400, 'Invalid price');
    previousState = { price: item.price };
    item.price = price;
    await item.save();
    newState = { price: item.price };
  } else if (action.type === 'update_reorder_threshold') {
    const ing = await Ingredient.findById(action.targetId);
    if (!ing) throw new HttpError(404, 'Target ingredient no longer exists');
    const threshold = Number(action.payload.reorderThreshold);
    if (!Number.isFinite(threshold) || threshold < 0) throw new HttpError(400, 'Invalid reorder threshold');
    previousState = { reorderThreshold: ing.reorderThreshold };
    ing.reorderThreshold = threshold;
    await ing.save();
    newState = { reorderThreshold: ing.reorderThreshold };
  } else if (action.type === 'restock_ingredient') {
    const ing = await Ingredient.findById(action.targetId);
    if (!ing) throw new HttpError(404, 'Target ingredient no longer exists');
    const addQuantity = Number(action.payload.addQuantity);
    if (!Number.isFinite(addQuantity) || addQuantity <= 0) throw new HttpError(400, 'Invalid restock quantity');
    previousState = { quantity: ing.quantity };
    ing.quantity = Math.round((ing.quantity + addQuantity) * 1000) / 1000;
    await ing.save();
    newState = { quantity: ing.quantity };
  } else {
    throw new HttpError(400, 'Unsupported action type');
  }

  action.previousState = previousState;
  action.newState = newState;
  action.status = 'executed';
  action.executedAt = new Date();
  await action.save();

  audit('advisor_action_execute', req, {
    actionId: String(action._id),
    type: action.type,
    targetName: action.targetName,
  });

  return action;
}

async function undoAction(actionId, req) {
  if (!mongoose.isValidObjectId(actionId)) throw new HttpError(400, 'Invalid action ID');
  const action = await AdvisorAction.findById(actionId);
  if (!action) throw new HttpError(404, 'Advisor action not found');
  if (action.status !== 'executed') throw new HttpError(409, `Only executed actions can be undone (current status: ${action.status})`);
  if (!action.previousState) throw new HttpError(400, 'No previous state snapshot available to undo');

  if (action.type === 'toggle_menu_availability') {
    const item = await MenuItem.findById(action.targetId);
    if (!item) throw new HttpError(404, 'Target menu item no longer exists');
    item.isAvailable = Boolean(action.previousState.isAvailable);
    await item.save();
  } else if (action.type === 'update_menu_price') {
    const item = await MenuItem.findById(action.targetId);
    if (!item) throw new HttpError(404, 'Target menu item no longer exists');
    item.price = Number(action.previousState.price);
    await item.save();
  } else if (action.type === 'update_reorder_threshold') {
    const ing = await Ingredient.findById(action.targetId);
    if (!ing) throw new HttpError(404, 'Target ingredient no longer exists');
    ing.reorderThreshold = Number(action.previousState.reorderThreshold);
    await ing.save();
  } else if (action.type === 'restock_ingredient') {
    const ing = await Ingredient.findById(action.targetId);
    if (!ing) throw new HttpError(404, 'Target ingredient no longer exists');
    ing.quantity = Math.max(0, Number(action.previousState.quantity));
    await ing.save();
  } else {
    throw new HttpError(400, 'Unsupported action type');
  }

  action.status = 'undone';
  action.undoneAt = new Date();
  await action.save();

  audit('advisor_action_undo', req, {
    actionId: String(action._id),
    type: action.type,
    targetName: action.targetName,
  });

  return action;
}

module.exports = { validateAndCreateActions, executeAction, undoAction };
