/**
 * Operational Transform (OT) Service
 * Implements a simplified OT algorithm for text collaboration
 * 
 * Operations: insert(pos, content) | delete(pos, length) | retain(length)
 * Uses revision-based transformation with server as authority
 */

const { v4: uuidv4 } = require('uuid');

class OTService {
  /**
   * Transform operation A against concurrent operation B
   * Returns transformed A that can be applied after B
   */
  static transform(opA, opB) {
    if (opA.type === 'insert' && opB.type === 'insert') {
      return this._transformInsertInsert(opA, opB);
    }
    if (opA.type === 'insert' && opB.type === 'delete') {
      return this._transformInsertDelete(opA, opB);
    }
    if (opA.type === 'delete' && opB.type === 'insert') {
      return this._transformDeleteInsert(opA, opB);
    }
    if (opA.type === 'delete' && opB.type === 'delete') {
      return this._transformDeleteDelete(opA, opB);
    }
    return opA;
  }

  static _transformInsertInsert(opA, opB) {
    const transformed = { ...opA };
    if (opB.position < opA.position ||
      (opB.position === opA.position && opB.userId < opA.userId)) {
      transformed.position = opA.position + opB.content.length;
    }
    return transformed;
  }

  static _transformInsertDelete(opA, opB) {
    const transformed = { ...opA };
    if (opB.position + opB.length <= opA.position) {
      transformed.position = opA.position - opB.length;
    } else if (opB.position < opA.position) {
      transformed.position = opB.position;
    }
    return transformed;
  }

  static _transformDeleteInsert(opA, opB) {
    const transformed = { ...opA };
    if (opB.position <= opA.position) {
      transformed.position = opA.position + opB.content.length;
    } else if (opB.position < opA.position + opA.length) {
      transformed.length = opA.length + opB.content.length;
    }
    return transformed;
  }

  static _transformDeleteDelete(opA, opB) {
    const transformed = { ...opA };
    if (opB.position + opB.length <= opA.position) {
      transformed.position = opA.position - opB.length;
    } else if (opA.position + opA.length <= opB.position) {
      // No overlap
    } else {
      // Overlapping deletes
      const overlapStart = Math.max(opA.position, opB.position);
      const overlapEnd = Math.min(opA.position + opA.length, opB.position + opB.length);
      const overlapLength = overlapEnd - overlapStart;

      if (opB.position <= opA.position) {
        transformed.position = opB.position;
        transformed.length = Math.max(0, opA.length - overlapLength);
      } else {
        transformed.length = Math.max(0, opA.length - overlapLength);
      }
    }
    return transformed;
  }

  /**
   * Transform a list of operations against a list of concurrent operations
   */
  static transformAll(ops, concurrentOps) {
    let result = [...ops];
    for (const concurrentOp of concurrentOps) {
      result = result.map(op => this.transform(op, concurrentOp));
    }
    return result;
  }

  /**
   * Apply operation to text content
   */
  static applyOperation(content, op) {
    switch (op.type) {
      case 'insert':
        return content.slice(0, op.position) + op.content + content.slice(op.position);
      case 'delete': {
        const start = Math.max(0, op.position);
        const end = Math.min(content.length, op.position + op.length);
        return content.slice(0, start) + content.slice(end);
      }
      default:
        return content;
    }
  }

  /**
   * Apply a series of operations to content
   */
  static applyOperations(content, ops) {
    return ops.reduce((text, op) => this.applyOperation(text, op), content);
  }

  /**
   * Create a standardized operation object
   */
  static createOperation({ type, position, content = '', length = 0, userId, revision, attributes = {} }) {
    return {
      id: uuidv4(),
      type,
      position,
      content,
      length: type === 'delete' ? (length || content.length) : content.length,
      userId: userId.toString(),
      revision,
      attributes,
      timestamp: Date.now(),
      vectorClock: {},
    };
  }

  /**
   * Compose multiple operations into one (for efficiency)
   */
  static compose(ops) {
    if (ops.length === 0) return null;
    if (ops.length === 1) return ops[0];

    // Simple composition: return last op for now
    // Full composition would merge adjacent inserts/deletes
    return ops[ops.length - 1];
  }

  /**
   * Validate an operation before applying
   */
  static validate(op, contentLength) {
    if (!op || !op.type) return { valid: false, error: 'Missing operation type' };
    if (op.position < 0) return { valid: false, error: 'Negative position' };

    if (op.type === 'insert') {
      if (op.position > contentLength) return { valid: false, error: 'Insert position out of bounds' };
      if (!op.content && op.content !== '') return { valid: false, error: 'Insert missing content' };
    }

    if (op.type === 'delete') {
      if (op.position > contentLength) return { valid: false, error: 'Delete position out of bounds' };
      if (op.length <= 0) return { valid: false, error: 'Delete length must be positive' };
    }

    return { valid: true };
  }
}

/**
 * Vector Clock for causality tracking
 */
class VectorClock {
  constructor(clock = {}) {
    this.clock = { ...clock };
  }

  increment(nodeId) {
    this.clock[nodeId] = (this.clock[nodeId] || 0) + 1;
    return this;
  }

  merge(otherClock) {
    const merged = { ...this.clock };
    for (const [nodeId, time] of Object.entries(otherClock)) {
      merged[nodeId] = Math.max(merged[nodeId] || 0, time);
    }
    this.clock = merged;
    return this;
  }

  happensBefore(otherClock) {
    const keys = new Set([...Object.keys(this.clock), ...Object.keys(otherClock)]);
    let strictlyLess = false;

    for (const key of keys) {
      const a = this.clock[key] || 0;
      const b = otherClock[key] || 0;
      if (a > b) return false;
      if (a < b) strictlyLess = true;
    }
    return strictlyLess;
  }

  isConcurrent(otherClock) {
    return !this.happensBefore(otherClock) && !new VectorClock(otherClock).happensBefore(this.clock);
  }

  toObject() {
    return { ...this.clock };
  }
}

/**
 * Quill Delta-based OT (for rich text)
 * Simplified delta composition and transformation
 */
class DeltaOT {
  static compose(deltaA, deltaB) {
    // Basic delta compose - in production use quill-delta library
    if (!deltaA || !deltaA.ops) return deltaB;
    if (!deltaB || !deltaB.ops) return deltaA;

    return {
      ops: [...deltaA.ops, ...deltaB.ops],
    };
  }

  static transform(deltaA, deltaB, priority = false) {
    // Transform deltaA against deltaB
    // priority = true means deltaA wins on conflict
    return deltaA; // Simplified - use quill-delta for production
  }

  static apply(content, delta) {
    if (!delta || !delta.ops) return content;

    let result = '';
    let index = 0;

    for (const op of delta.ops) {
      if (op.retain) {
        result += content.slice(index, index + op.retain);
        index += op.retain;
      } else if (typeof op.insert === 'string') {
        result += op.insert;
      } else if (op.delete) {
        index += op.delete;
      }
    }

    result += content.slice(index);
    return result;
  }
}

module.exports = { OTService, VectorClock, DeltaOT };
