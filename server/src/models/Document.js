const mongoose = require('mongoose');

// Operation schema for OT/CRDT
const operationSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: { type: String, enum: ['insert', 'delete', 'retain', 'format'], required: true },
  position: { type: Number, required: true },
  content: { type: String, default: '' },
  length: { type: Number, default: 0 },
  attributes: { type: mongoose.Schema.Types.Mixed, default: {} },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  timestamp: { type: Date, default: Date.now },
  vectorClock: { type: Map, of: Number, default: {} },
  revision: { type: Number, required: true },
}, { _id: false });

// Version snapshot schema
const snapshotSchema = new mongoose.Schema({
  revision: { type: Number, required: true },
  content: { type: String, required: true },
  delta: { type: mongoose.Schema.Types.Mixed, default: null }, // Quill delta
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  label: { type: String, default: '' },
}, { _id: true });

// Collaborator schema
const collaboratorSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['owner', 'editor', 'viewer', 'commenter'], default: 'viewer' },
  addedAt: { type: Date, default: Date.now },
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { _id: false });

// Chat message schema
const chatMessageSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  content: { type: String, required: true, maxlength: 2000 },
  type: { type: String, enum: ['text', 'system', 'reaction'], default: 'text' },
  timestamp: { type: Date, default: Date.now },
}, { _id: true });

const documentSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Document title is required'],
    trim: true,
    maxlength: [200, 'Title cannot exceed 200 characters'],
    default: 'Untitled Document',
  },
  content: {
    type: String,
    default: '',
  },
  delta: {
    // Quill Delta format for rich text
    type: mongoose.Schema.Types.Mixed,
    default: { ops: [] },
  },
  revision: {
    type: Number,
    default: 0,
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  collaborators: [collaboratorSchema],
  visibility: {
    type: String,
    enum: ['private', 'shared', 'public'],
    default: 'private',
  },
  // Recent operations buffer (last 1000 ops for delta sync)
  operations: {
    type: [operationSchema],
    default: [],
    validate: {
      validator: function (ops) { return ops.length <= 1000; },
      message: 'Operations buffer cannot exceed 1000 entries',
    },
  },
  // Version history snapshots
  snapshots: {
    type: [snapshotSchema],
    default: [],
  },
  // Chat messages
  chatMessages: {
    type: [chatMessageSchema],
    default: [],
  },
  // Vector clock for causality tracking
  vectorClock: {
    type: Map,
    of: Number,
    default: {},
  },
  // Metadata
  wordCount: { type: Number, default: 0 },
  characterCount: { type: Number, default: 0 },
  lastEditedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  isDeleted: { type: Boolean, default: false },
}, {
  timestamps: true,
});

// Indexes
documentSchema.index({ owner: 1, createdAt: -1 });
documentSchema.index({ 'collaborators.user': 1 });
documentSchema.index({ visibility: 1 });
documentSchema.index({ isDeleted: 1 });

// Virtual: all users with access
documentSchema.virtual('allUsers').get(function () {
  return [
    { user: this.owner, role: 'owner' },
    ...this.collaborators,
  ];
});

// Method: check if user has access
documentSchema.methods.hasAccess = function (userId, minRole = 'viewer') {
  const roles = ['viewer', 'commenter', 'editor', 'owner'];
  const minRoleIndex = roles.indexOf(minRole);

  if (this.visibility === 'public' && minRole === 'viewer') return true;

  if (this.owner.toString() === userId.toString()) return true;

  const collaborator = this.collaborators.find(
    c => c.user.toString() === userId.toString()
  );

  if (!collaborator) return false;
  return roles.indexOf(collaborator.role) >= minRoleIndex;
};

// Method: get user role
documentSchema.methods.getUserRole = function (userId) {
  if (this.owner.toString() === userId.toString()) return 'owner';
  const collab = this.collaborators.find(
    c => c.user.toString() === userId.toString()
  );
  return collab ? collab.role : null;
};

// Method: create snapshot
documentSchema.methods.createSnapshot = function (userId, label = '') {
  const snapshot = {
    revision: this.revision,
    content: this.content,
    delta: this.delta,
    createdBy: userId,
    label: label || `Version ${this.snapshots.length + 1}`,
  };
  this.snapshots.push(snapshot);
  // Keep only last 50 snapshots
  if (this.snapshots.length > 50) {
    this.snapshots = this.snapshots.slice(-50);
  }
  return snapshot;
};

module.exports = mongoose.model('Document', documentSchema);
