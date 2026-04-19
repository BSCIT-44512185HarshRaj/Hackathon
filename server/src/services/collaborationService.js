const Document = require('../models/Document');
const { OTService, VectorClock } = require('./otService');
const logger = require('../utils/logger');

class CollaborationService {
  constructor() {
    // In-memory session state (use Redis for multi-instance)
    this.sessions = new Map(); // docId -> { users, content, revision, pendingOps }
  }

  /**
   * Initialize a document session
   */
  async initSession(docId) {
    if (this.sessions.has(docId)) {
      return this.sessions.get(docId);
    }

    const doc = await Document.findById(docId);
    if (!doc) throw new Error('Document not found');

    const session = {
      docId: docId.toString(),
      users: new Map(),        // socketId -> userInfo
      content: doc.content || '',
      delta: doc.delta || { ops: [] },
      revision: doc.revision || 0,
      pendingOps: [],          // Unacknowledged ops
      vectorClock: new VectorClock(Object.fromEntries(doc.vectorClock || [])),
      lastSaved: Date.now(),
      saveTimer: null,
    };

    this.sessions.set(docId.toString(), session);
    logger.info(`Session initialized for document ${docId}`);

    return session;
  }

  /**
   * Join a document session
   */
  async joinSession(docId, socketId, userInfo) {
    let session = this.sessions.get(docId.toString());
    if (!session) {
      session = await this.initSession(docId);
    }

    session.users.set(socketId, {
      ...userInfo,
      socketId,
      joinedAt: Date.now(),
      cursor: { index: 0, length: 0 },
    });

    logger.info(`User ${userInfo.userId} joined document ${docId}`);
    return session;
  }

  /**
   * Leave a document session
   */
  leaveSession(docId, socketId) {
    const session = this.sessions.get(docId.toString());
    if (!session) return;

    session.users.delete(socketId);

    // Clean up empty sessions after delay
    if (session.users.size === 0) {
      setTimeout(async () => {
        const s = this.sessions.get(docId.toString());
        if (s && s.users.size === 0) {
          await this.saveSession(docId.toString());
          this.sessions.delete(docId.toString());
          logger.info(`Session cleaned up for document ${docId}`);
        }
      }, 30000); // 30 second grace period
    }
  }

  /**
   * Apply an operation with OT conflict resolution
   */
  async applyOperation(docId, op, socketId) {
    const session = this.sessions.get(docId.toString());
    if (!session) throw new Error('Session not found');

    const userInfo = session.users.get(socketId);
    if (!userInfo) throw new Error('User not in session');

    // Find operations since client's revision
    const doc = await Document.findById(docId);
    if (!doc) throw new Error('Document not found');

    const serverOps = doc.operations.filter(o => o.revision > op.revision);

    // Transform incoming op against concurrent server ops
    let transformedOp = { ...op, revision: session.revision + 1 };
    for (const serverOp of serverOps) {
      transformedOp = OTService.transform(transformedOp, serverOp);
    }

    // Validate the transformed operation
    const validation = OTService.validate(transformedOp, session.content.length);
    if (!validation.valid) {
      logger.warn(`Invalid operation from ${userInfo.userId}: ${validation.error}`);
      return null;
    }

    // Apply to session content
    session.content = OTService.applyOperation(session.content, transformedOp);
    session.revision++;
    transformedOp.revision = session.revision;

    // Update vector clock
    session.vectorClock.increment(userInfo.userId);
    transformedOp.vectorClock = session.vectorClock.toObject();

    // Schedule async save
    this.scheduleSave(docId.toString(), session);

    return transformedOp;
  }

  /**
   * Apply a delta (Quill rich text) operation
   */
  async applyDelta(docId, delta, socketId) {
    const session = this.sessions.get(docId.toString());
    if (!session) throw new Error('Session not found');

    const userInfo = session.users.get(socketId);
    if (!userInfo) throw new Error('User not in session');

    // Update revision
    session.revision++;

    // Apply delta to get plain text content
    if (delta && delta.ops) {
      let plainText = '';
      for (const op of delta.ops) {
        if (typeof op.insert === 'string') plainText += op.insert;
        else if (op.insert) plainText += ' ';
      }
      session.content = plainText;
    }

    // Update session delta (full document state)
    session.delta = delta;

    const enrichedDelta = {
      ...delta,
      revision: session.revision,
      userId: userInfo.userId,
      socketId,
      timestamp: Date.now(),
    };

    // Schedule save
    this.scheduleSave(docId.toString(), session);

    return enrichedDelta;
  }

  /**
   * Update cursor position for a user
   */
  updateCursor(docId, socketId, cursorData) {
    const session = this.sessions.get(docId.toString());
    if (!session) return;

    const userInfo = session.users.get(socketId);
    if (!userInfo) return;

    userInfo.cursor = cursorData;
    return userInfo;
  }

  /**
   * Get session state for syncing a reconnecting client
   */
  async getFullState(docId) {
    const session = this.sessions.get(docId.toString());

    if (session) {
      return {
        content: session.content,
        delta: session.delta,
        revision: session.revision,
        users: Array.from(session.users.values()),
      };
    }

    // Load from DB
    const doc = await Document.findById(docId)
      .populate('owner', 'name email color')
      .select('content delta revision');

    if (!doc) throw new Error('Document not found');

    return {
      content: doc.content,
      delta: doc.delta,
      revision: doc.revision,
      users: [],
    };
  }

  /**
   * Get delta since a specific revision (for efficient sync)
   */
  async getDeltaSince(docId, fromRevision) {
    const doc = await Document.findById(docId);
    if (!doc) throw new Error('Document not found');

    const ops = doc.operations.filter(op => op.revision > fromRevision);
    const session = this.sessions.get(docId.toString());
    const currentRevision = session ? session.revision : doc.revision;

    return { ops, revision: currentRevision };
  }

  /**
   * Add a chat message to a document session
   */
  async addChatMessage(docId, userId, content) {
    const message = {
      user: userId,
      content,
      type: 'text',
      timestamp: new Date(),
    };

    await Document.findByIdAndUpdate(docId, {
      $push: { chatMessages: { $each: [message], $slice: -500 } }
    });

    return message;
  }

  /**
   * Schedule a debounced save to MongoDB
   */
  scheduleSave(docId, session) {
    if (session.saveTimer) clearTimeout(session.saveTimer);

    session.saveTimer = setTimeout(async () => {
      await this.saveSession(docId);
    }, 2000); // Save after 2 seconds of inactivity
  }

  /**
   * Save session state to MongoDB
   */
  async saveSession(docId) {
    const session = this.sessions.get(docId);
    if (!session) return;

    try {
      const doc = await Document.findByIdAndUpdate(docId, {
        content: session.content,
        delta: session.delta,
        revision: session.revision,
        vectorClock: Object.fromEntries(
          Object.entries(session.vectorClock.toObject())
        ),
        characterCount: session.content.length,
        wordCount: session.content.split(/\s+/).filter(Boolean).length,
      }, { new: true });

      if (doc) {
        // Auto-create snapshot every 50 revisions
        if (session.revision % 50 === 0 && session.revision > 0) {
          doc.createSnapshot(null, `Auto-save at revision ${session.revision}`);
          await doc.save();
        }
        session.lastSaved = Date.now();
        logger.info(`Saved document ${docId} at revision ${session.revision}`);
      }
    } catch (error) {
      logger.error(`Failed to save document ${docId}:`, error);
    }
  }

  /**
   * Get active users in a document
   */
  getActiveUsers(docId) {
    const session = this.sessions.get(docId.toString());
    if (!session) return [];
    return Array.from(session.users.values());
  }

  /**
   * Rollback document to a snapshot
   */
  async rollbackToSnapshot(docId, snapshotId, requestingUserId) {
    const doc = await Document.findById(docId);
    if (!doc) throw new Error('Document not found');

    const snapshot = doc.snapshots.id(snapshotId);
    if (!snapshot) throw new Error('Snapshot not found');

    // Create a checkpoint before rollback
    doc.createSnapshot(requestingUserId, `Before rollback to "${snapshot.label}"`);

    doc.content = snapshot.content;
    doc.delta = snapshot.delta;
    doc.revision++;
    await doc.save();

    // Update session
    const session = this.sessions.get(docId.toString());
    if (session) {
      session.content = snapshot.content;
      session.delta = snapshot.delta;
      session.revision = doc.revision;
    }

    return {
      content: doc.content,
      delta: doc.delta,
      revision: doc.revision,
      snapshot,
    };
  }
}

module.exports = new CollaborationService();
