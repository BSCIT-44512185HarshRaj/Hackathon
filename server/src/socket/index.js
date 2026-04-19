const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Document = require('../models/Document');
const collaborationService = require('../services/collaborationService');
const logger = require('../utils/logger');

let io;

function initSocket(server) {
  io = new Server(server, {
    cors: {
      origin: process.env.CLIENT_URL || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Auth middleware
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.split(' ')[1];

      if (!token) return next(new Error('Authentication required'));

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('name email color avatar');

      if (!user) return next(new Error('User not found'));

      socket.user = user;
      next();
    } catch (err) {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    logger.info(`User ${socket.user.name} connected: ${socket.id}`);

    // Update user online status
    User.findByIdAndUpdate(socket.user._id, { isOnline: true }).exec();

    // ─────────────────────────────────────────
    // DOCUMENT EVENTS
    // ─────────────────────────────────────────

    /**
     * Join a document room
     */
    socket.on('document:join', async ({ docId }) => {
      try {
        const doc = await Document.findById(docId)
          .populate('owner', 'name email color')
          .populate('collaborators.user', 'name email color');

        if (!doc) return socket.emit('error', { message: 'Document not found' });

        // Check access
        const userId = socket.user._id.toString();
        if (!doc.hasAccess(userId)) {
          return socket.emit('error', { message: 'Access denied' });
        }

        // Leave any previous document room
        const prevRooms = [...socket.rooms].filter(r => r.startsWith('doc:'));
        for (const room of prevRooms) {
          const prevDocId = room.replace('doc:', '');
          socket.leave(room);
          collaborationService.leaveSession(prevDocId, socket.id);
          socket.to(room).emit('presence:left', {
            userId, socketId: socket.id, name: socket.user.name
          });
        }

        // Join room
        const room = `doc:${docId}`;
        socket.join(room);

        // Init session
        const session = await collaborationService.joinSession(docId, socket.id, {
          userId,
          name: socket.user.name,
          email: socket.user.email,
          color: socket.user.color,
          avatar: socket.user.avatar,
        });

        // Send full document state to joining user
        const state = await collaborationService.getFullState(docId);
        socket.emit('document:state', {
          docId,
          ...state,
          role: doc.getUserRole(userId),
          doc: {
            title: doc.title,
            collaborators: doc.collaborators,
            visibility: doc.visibility,
            snapshots: doc.snapshots.slice(-10),
            chatMessages: doc.chatMessages.slice(-50),
          },
        });

        // Notify others of new presence
        const activeUsers = collaborationService.getActiveUsers(docId);
        socket.to(room).emit('presence:joined', {
          userId,
          socketId: socket.id,
          name: socket.user.name,
          color: socket.user.color,
          avatar: socket.user.avatar,
          activeUsers,
        });

        // Send active users list to joiner
        socket.emit('presence:list', { activeUsers });

        logger.info(`${socket.user.name} joined document ${docId}`);
      } catch (err) {
        logger.error('document:join error:', err);
        socket.emit('error', { message: err.message });
      }
    });

    /**
     * Leave a document room
     */
    socket.on('document:leave', ({ docId }) => {
      const room = `doc:${docId}`;
      socket.leave(room);
      collaborationService.leaveSession(docId, socket.id);

      socket.to(room).emit('presence:left', {
        userId: socket.user._id.toString(),
        socketId: socket.id,
        name: socket.user.name,
      });
    });

    /**
     * Handle real-time text operation (OT)
     */
    socket.on('document:operation', async ({ docId, operation }) => {
      try {
        const userId = socket.user._id.toString();
        const doc = await Document.findById(docId);
        if (!doc || !doc.hasAccess(userId, 'editor')) {
          return socket.emit('error', { message: 'Access denied' });
        }

        const transformedOp = await collaborationService.applyOperation(
          docId, { ...operation, userId }, socket.id
        );

        if (!transformedOp) {
          return socket.emit('operation:rejected', { operation, reason: 'Invalid operation' });
        }

        // Acknowledge to sender
        socket.emit('operation:ack', {
          operationId: operation.id,
          revision: transformedOp.revision,
        });

        // Broadcast transformed op to all others in room
        socket.to(`doc:${docId}`).emit('document:operation', {
          operation: transformedOp,
          userId,
          name: socket.user.name,
        });

        // Save operation to DB
        await Document.findByIdAndUpdate(docId, {
          $push: {
            operations: {
              $each: [transformedOp],
              $slice: -1000,
            }
          },
          lastEditedBy: socket.user._id,
        });

      } catch (err) {
        logger.error('document:operation error:', err);
        socket.emit('error', { message: 'Operation failed' });
      }
    });

    /**
     * Handle Quill delta (rich text)
     */
    socket.on('document:delta', async ({ docId, delta, source }) => {
      try {
        if (source !== 'user') return; // Ignore non-user changes

        const userId = socket.user._id.toString();
        const doc = await Document.findById(docId);
        if (!doc || !doc.hasAccess(userId, 'editor')) {
          return socket.emit('error', { message: 'Access denied' });
        }

        const enrichedDelta = await collaborationService.applyDelta(
          docId, delta, socket.id
        );

        // Broadcast to others
        socket.to(`doc:${docId}`).emit('document:delta', {
          delta: enrichedDelta,
          userId,
          name: socket.user.name,
          color: socket.user.color,
        });

        // Ack
        socket.emit('delta:ack', { revision: enrichedDelta.revision });

      } catch (err) {
        logger.error('document:delta error:', err);
        socket.emit('error', { message: 'Delta sync failed' });
      }
    });

    /**
     * Handle full content sync (for reconnection)
     */
    socket.on('document:sync', async ({ docId, fromRevision }) => {
      try {
        const { ops, revision } = await collaborationService.getDeltaSince(docId, fromRevision);

        if (ops.length > 0) {
          socket.emit('document:sync:ops', { ops, revision });
        } else {
          const state = await collaborationService.getFullState(docId);
          socket.emit('document:state', { docId, ...state });
        }
      } catch (err) {
        socket.emit('error', { message: 'Sync failed' });
      }
    });

    // ─────────────────────────────────────────
    // CURSOR EVENTS
    // ─────────────────────────────────────────

    socket.on('cursor:update', ({ docId, cursor }) => {
      const userInfo = collaborationService.updateCursor(docId, socket.id, cursor);
      if (!userInfo) return;

      socket.to(`doc:${docId}`).emit('cursor:update', {
        userId: socket.user._id.toString(),
        socketId: socket.id,
        name: socket.user.name,
        color: socket.user.color,
        cursor,
      });
    });

    socket.on('selection:update', ({ docId, selection }) => {
      socket.to(`doc:${docId}`).emit('selection:update', {
        userId: socket.user._id.toString(),
        socketId: socket.id,
        color: socket.user.color,
        selection,
      });
    });

    // ─────────────────────────────────────────
    // CHAT EVENTS
    // ─────────────────────────────────────────

    socket.on('chat:message', async ({ docId, content }) => {
      try {
        if (!content || content.trim().length === 0) return;
        if (content.length > 2000) return socket.emit('error', { message: 'Message too long' });

        const userId = socket.user._id.toString();
        const doc = await Document.findById(docId);
        if (!doc || !doc.hasAccess(userId)) {
          return socket.emit('error', { message: 'Access denied' });
        }

        const message = await collaborationService.addChatMessage(
          docId, socket.user._id, content.trim()
        );

        const fullMessage = {
          ...message,
          user: {
            _id: socket.user._id,
            name: socket.user.name,
            color: socket.user.color,
            avatar: socket.user.avatar,
          },
          timestamp: new Date().toISOString(),
        };

        io.to(`doc:${docId}`).emit('chat:message', fullMessage);
      } catch (err) {
        logger.error('chat:message error:', err);
        socket.emit('error', { message: 'Message failed' });
      }
    });

    socket.on('chat:typing', ({ docId, isTyping }) => {
      socket.to(`doc:${docId}`).emit('chat:typing', {
        userId: socket.user._id.toString(),
        name: socket.user.name,
        isTyping,
      });
    });

    // ─────────────────────────────────────────
    // DOCUMENT MANAGEMENT EVENTS
    // ─────────────────────────────────────────

    socket.on('document:title', async ({ docId, title }) => {
      try {
        const doc = await Document.findById(docId);
        if (!doc || !doc.hasAccess(socket.user._id.toString(), 'editor')) {
          return socket.emit('error', { message: 'Access denied' });
        }

        await Document.findByIdAndUpdate(docId, { title: title.slice(0, 200) });

        io.to(`doc:${docId}`).emit('document:title', {
          title,
          userId: socket.user._id.toString(),
          name: socket.user.name,
        });
      } catch (err) {
        socket.emit('error', { message: 'Title update failed' });
      }
    });

    socket.on('document:snapshot', async ({ docId, label }) => {
      try {
        const doc = await Document.findById(docId);
        if (!doc || !doc.hasAccess(socket.user._id.toString(), 'editor')) {
          return socket.emit('error', { message: 'Access denied' });
        }

        const snapshot = doc.createSnapshot(socket.user._id, label);
        await doc.save();

        io.to(`doc:${docId}`).emit('document:snapshot:created', {
          snapshot,
          userId: socket.user._id.toString(),
          name: socket.user.name,
        });
      } catch (err) {
        socket.emit('error', { message: 'Snapshot failed' });
      }
    });

    socket.on('document:rollback', async ({ docId, snapshotId }) => {
      try {
        const doc = await Document.findById(docId);
        if (!doc || !doc.hasAccess(socket.user._id.toString(), 'editor')) {
          return socket.emit('error', { message: 'Access denied' });
        }

        const result = await collaborationService.rollbackToSnapshot(
          docId, snapshotId, socket.user._id
        );

        io.to(`doc:${docId}`).emit('document:rollback', {
          content: result.content,
          delta: result.delta,
          revision: result.revision,
          snapshot: result.snapshot,
          rolledBackBy: { id: socket.user._id, name: socket.user.name },
        });
      } catch (err) {
        socket.emit('error', { message: 'Rollback failed: ' + err.message });
      }
    });

    // ─────────────────────────────────────────
    // DISCONNECT
    // ─────────────────────────────────────────

    socket.on('disconnect', async (reason) => {
      logger.info(`User ${socket.user.name} disconnected: ${reason}`);

      // Update user status
      User.findByIdAndUpdate(socket.user._id, {
        isOnline: false,
        lastSeen: new Date(),
      }).exec();

      // Leave all document rooms
      const rooms = [...socket.rooms].filter(r => r.startsWith('doc:'));
      for (const room of rooms) {
        const docId = room.replace('doc:', '');
        collaborationService.leaveSession(docId, socket.id);

        socket.to(room).emit('presence:left', {
          userId: socket.user._id.toString(),
          socketId: socket.id,
          name: socket.user.name,
          reason,
        });
      }
    });

    socket.on('error', (err) => {
      logger.error(`Socket error for ${socket.user?.name}:`, err);
    });
  });

  logger.info('Socket.IO initialized');
  return io;
}

function getIO() {
  if (!io) throw new Error('Socket.IO not initialized');
  return io;
}

module.exports = { initSocket, getIO };
