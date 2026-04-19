const express = require('express');
const Document = require('../models/Document');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const router = express.Router();

// All routes require authentication
router.use(authenticate);

// List user's documents
router.get('/', async (req, res, next) => {
  try {
    const { page = 1, limit = 20, search } = req.query;
    const userId = req.user._id;

    const query = {
      isDeleted: false,
      $or: [
        { owner: userId },
        { 'collaborators.user': userId },
        { visibility: 'public' },
      ],
    };

    if (search) {
      query.title = { $regex: search, $options: 'i' };
    }

    const total = await Document.countDocuments(query);
    const docs = await Document.find(query)
      .populate('owner', 'name email color avatar')
      .populate('collaborators.user', 'name email color')
      .populate('lastEditedBy', 'name')
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .select('-content -delta -operations -chatMessages');

    res.json({
      success: true,
      data: docs,
      pagination: { page: parseInt(page), limit: parseInt(limit), total },
    });
  } catch (err) {
    next(err);
  }
});

// Create document
router.post('/', async (req, res, next) => {
  try {
    const { title, visibility } = req.body;

    const doc = await Document.create({
      title: title || 'Untitled Document',
      owner: req.user._id,
      visibility: visibility || 'private',
    });

    await doc.populate('owner', 'name email color avatar');
    res.status(201).json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
});

// Get single document
router.get('/:id', async (req, res, next) => {
  try {
    const doc = await Document.findOne({ _id: req.params.id, isDeleted: false })
      .populate('owner', 'name email color avatar')
      .populate('collaborators.user', 'name email color avatar')
      .populate('lastEditedBy', 'name')
      .populate('chatMessages.user', 'name color avatar')
      .populate('snapshots.createdBy', 'name');

    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    if (!doc.hasAccess(req.user._id.toString())) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    res.json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
});

// Update document metadata
router.patch('/:id', async (req, res, next) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });

    if (!doc.hasAccess(req.user._id.toString(), 'editor')) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const allowedFields = ['title', 'visibility'];
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) doc[field] = req.body[field];
    }

    await doc.save();
    res.json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
});

// Delete document
router.delete('/:id', async (req, res, next) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });

    if (doc.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Only owner can delete' });
    }

    doc.isDeleted = true;
    await doc.save();
    res.json({ success: true, message: 'Document deleted' });
  } catch (err) {
    next(err);
  }
});

// Add collaborator
router.post('/:id/collaborators', async (req, res, next) => {
  try {
    const { email, role = 'editor' } = req.body;
    const doc = await Document.findById(req.params.id);

    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });

    const userRole = doc.getUserRole(req.user._id.toString());
    if (!['owner', 'editor'].includes(userRole)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const targetUser = await User.findOne({ email });
    if (!targetUser) return res.status(404).json({ success: false, message: 'User not found' });

    if (doc.owner.toString() === targetUser._id.toString()) {
      return res.status(400).json({ success: false, message: 'User is already the owner' });
    }

    const existingIdx = doc.collaborators.findIndex(
      c => c.user.toString() === targetUser._id.toString()
    );

    if (existingIdx >= 0) {
      doc.collaborators[existingIdx].role = role;
    } else {
      doc.collaborators.push({ user: targetUser._id, role, addedBy: req.user._id });
    }

    await doc.save();
    await doc.populate('collaborators.user', 'name email color avatar');

    res.json({ success: true, data: doc.collaborators });
  } catch (err) {
    next(err);
  }
});

// Remove collaborator
router.delete('/:id/collaborators/:userId', async (req, res, next) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });

    const isOwner = doc.owner.toString() === req.user._id.toString();
    const isSelf = req.params.userId === req.user._id.toString();

    if (!isOwner && !isSelf) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    doc.collaborators = doc.collaborators.filter(
      c => c.user.toString() !== req.params.userId
    );
    await doc.save();

    res.json({ success: true, message: 'Collaborator removed' });
  } catch (err) {
    next(err);
  }
});

// Get version history
router.get('/:id/history', async (req, res, next) => {
  try {
    const doc = await Document.findById(req.params.id)
      .populate('snapshots.createdBy', 'name color')
      .select('snapshots revision');

    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
    if (!doc.hasAccess(req.user._id.toString())) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    res.json({ success: true, data: doc.snapshots });
  } catch (err) {
    next(err);
  }
});

// Rollback to snapshot
router.post('/:id/history/:snapshotId/rollback', async (req, res, next) => {
  try {
    const doc = await Document.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });

    if (!doc.hasAccess(req.user._id.toString(), 'editor')) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const collaborationService = require('../services/collaborationService');
    const result = await collaborationService.rollbackToSnapshot(
      req.params.id, req.params.snapshotId, req.user._id
    );

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
