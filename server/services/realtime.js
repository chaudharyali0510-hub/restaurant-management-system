// Real-time WebSocket hub powered by Socket.io.
//
// Security & room model:
//  - On connection, parses the HttpOnly JWT cookie (same validation as middleware/auth.js:
//    signature, isActive, and tokenVersion).
//  - Authenticated staff join rooms `staff`, `role:<role>`, and `user:<id>`.
//  - Authenticated customers join `user:<id>`.
//  - Any visitor on /track/:reference may join `track:<REF>` (strict RMS-... format) to receive
//    only the limited public status payload for that order reference.
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { COOKIE_NAME } = require('../middleware/auth');
const { parseOrigins } = require('../middleware/security');

const ORDER_REF_RE = /^RMS-\d{8}-[A-F0-9]{6}$/i;
let io = null;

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

async function authenticateSocket(socket) {
  try {
    const cookieToken = parseCookie(socket.handshake.headers?.cookie, COOKIE_NAME);
    const authToken = typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token !== 'cookie'
      ? socket.handshake.auth.token
      : null;
    const token = authToken || cookieToken;
    if (!token || !process.env.JWT_SECRET) return null;

    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const user = await User.findById(payload.id).select('_id role isActive tokenVersion');
    if (!user || !user.isActive) return null;
    if ((payload.tv ?? 0) !== (user.tokenVersion || 0)) return null;
    return user;
  } catch {
    return null;
  }
}

function initRealtime(httpServer) {
  const allowedOrigins = parseOrigins(process.env.CLIENT_URL || 'http://localhost:3000');
  io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins.length ? allowedOrigins : ['http://localhost:3000'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.on('connection', async (socket) => {
    const user = await authenticateSocket(socket);
    if (user) {
      socket.data.userId = String(user._id);
      socket.data.role = user.role;
      socket.join(`user:${user._id}`);
      if (user.role !== 'customer') {
        socket.join('staff');
        socket.join(`role:${user.role}`);
      }
    }

    socket.on('track:join', (ref) => {
      if (typeof ref !== 'string') return;
      const clean = ref.trim().toUpperCase();
      if (!ORDER_REF_RE.test(clean)) return;
      socket.join(`track:${clean}`);
    });

    socket.on('track:leave', (ref) => {
      if (typeof ref !== 'string') return;
      const clean = ref.trim().toUpperCase();
      if (!ORDER_REF_RE.test(clean)) return;
      socket.leave(`track:${clean}`);
    });
  });

  return io;
}

function getIO() {
  return io;
}

function emitOrderEvent(type, order) {
  if (!io || !order) return;
  const payload = {
    type,
    orderId: String(order._id || ''),
    reference: order.reference || '',
    status: order.status || '',
    deliveryStatus: order.deliveryStatus || '',
    source: order.source || '',
    orderType: order.orderType || '',
    total: order.total,
    updatedAt: new Date().toISOString(),
  };

  io.to('staff').emit('orders:changed', payload);

  if (order.createdBy) {
    io.to(`user:${order.createdBy}`).emit('orders:changed', payload);
  }
  if (order.reference) {
    io.to(`track:${String(order.reference).toUpperCase()}`).emit('order:track', {
      reference: order.reference,
      status: order.status,
      deliveryStatus: order.deliveryStatus,
      orderType: order.orderType,
      total: order.total,
    });
  }
  if (order.table) {
    io.to('staff').emit('tables:changed', { orderId: payload.orderId });
  }
}

function emitTablesChanged() {
  if (!io) return;
  io.to('staff').emit('tables:changed', { at: Date.now() });
}

function emitInventoryChanged() {
  if (!io) return;
  io.to('staff').emit('inventory:changed', { at: Date.now() });
}

function emitMenuChanged() {
  if (!io) return;
  io.emit('menu:changed', { at: Date.now() });
}

module.exports = {
  initRealtime,
  getIO,
  emitOrderEvent,
  emitTablesChanged,
  emitInventoryChanged,
  emitMenuChanged,
};
