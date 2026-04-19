import { useState, useEffect, useRef, useCallback } from 'react';
import { useSocket } from '../contexts/SocketContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';

export function useCollaboration(docId) {
  const { socket } = useSocket();
  const { user } = useAuth();
  const toast = useToast();

  const [docState, setDocState] = useState({
    title: '',
    content: '',
    delta: null,
    revision: 0,
    role: 'viewer',
    collaborators: [],
    snapshots: [],
    chatMessages: [],
    visibility: 'private',
  });

  const [activeUsers, setActiveUsers] = useState([]);
  const [remoteCursors, setRemoteCursors] = useState({});
  const [connected, setConnected] = useState(false);
  const [syncing, setSyncing] = useState(true);
  const [typingUsers, setTypingUsers] = useState({});

  const revisionRef = useRef(0);
  const pendingOpsRef = useRef([]);

  // Join document room on mount
  useEffect(() => {
    if (!socket || !docId) return;

    socket.emit('document:join', { docId });

    return () => {
      socket.emit('document:leave', { docId });
    };
  }, [socket, docId]);

  // Socket event listeners
  useEffect(() => {
    if (!socket) return;

    const handlers = {
      'document:state': (data) => {
        setDocState(prev => ({
          ...prev,
          title: data.doc?.title || prev.title,
          content: data.content || '',
          delta: data.delta,
          revision: data.revision || 0,
          role: data.role || prev.role,
          collaborators: data.doc?.collaborators || prev.collaborators,
          snapshots: data.doc?.snapshots || prev.snapshots,
          chatMessages: data.doc?.chatMessages || prev.chatMessages,
          visibility: data.doc?.visibility || prev.visibility,
        }));
        revisionRef.current = data.revision || 0;
        setSyncing(false);
        setConnected(true);
      },

      'document:delta': (data) => {
        if (data.userId === user._id) return; // Own change
        setDocState(prev => ({ ...prev, delta: data.delta }));
        revisionRef.current = data.delta?.revision || revisionRef.current;
      },

      'document:operation': (data) => {
        if (data.userId === user._id) return;
        // Apply remote op (handled by editor)
        setDocState(prev => ({
          ...prev,
          revision: data.operation.revision,
        }));
        revisionRef.current = data.operation.revision;
      },

      'document:title': (data) => {
        setDocState(prev => ({ ...prev, title: data.title }));
      },

      'document:rollback': (data) => {
        setDocState(prev => ({
          ...prev,
          content: data.content,
          delta: data.delta,
          revision: data.revision,
        }));
        revisionRef.current = data.revision;
        toast.info(`Document rolled back by ${data.rolledBackBy.name}`);
      },

      'document:snapshot:created': (data) => {
        setDocState(prev => ({
          ...prev,
          snapshots: [...(prev.snapshots || []), data.snapshot].slice(-50),
        }));
        toast.success('Snapshot created');
      },

      'presence:list': ({ activeUsers }) => {
        setActiveUsers(activeUsers || []);
      },

      'presence:joined': (data) => {
        setActiveUsers(data.activeUsers || []);
        toast.info(`${data.name} joined`);
      },

      'presence:left': (data) => {
        setActiveUsers(prev => prev.filter(u => u.socketId !== data.socketId));
        setRemoteCursors(prev => {
          const next = { ...prev };
          delete next[data.socketId];
          return next;
        });
      },

      'cursor:update': (data) => {
        if (data.userId === user._id) return;
        setRemoteCursors(prev => ({
          ...prev,
          [data.socketId]: {
            userId: data.userId,
            name: data.name,
            color: data.color,
            cursor: data.cursor,
          },
        }));
      },

      'selection:update': (data) => {
        if (data.userId === user._id) return;
        setRemoteCursors(prev => ({
          ...prev,
          [data.socketId]: {
            ...prev[data.socketId],
            color: data.color,
            selection: data.selection,
          },
        }));
      },

      'chat:message': (message) => {
        setDocState(prev => ({
          ...prev,
          chatMessages: [...(prev.chatMessages || []), message].slice(-500),
        }));
      },

      'chat:typing': ({ userId: typingUserId, name, isTyping }) => {
        if (typingUserId === user._id) return;
        setTypingUsers(prev => {
          const next = { ...prev };
          if (isTyping) next[typingUserId] = name;
          else delete next[typingUserId];
          return next;
        });
      },

      'operation:ack': ({ operationId, revision }) => {
        revisionRef.current = revision;
        pendingOpsRef.current = pendingOpsRef.current.filter(op => op.id !== operationId);
      },

      'operation:rejected': ({ reason }) => {
        toast.error(`Operation rejected: ${reason}`);
      },

      'error': ({ message }) => {
        toast.error(message);
      },
    };

    for (const [event, handler] of Object.entries(handlers)) {
      socket.on(event, handler);
    }

    return () => {
      for (const event of Object.keys(handlers)) {
        socket.off(event);
      }
    };
  }, [socket, user._id, toast]);

  // Emit delta change
  const sendDelta = useCallback((delta) => {
    if (!socket || !connected) return;
    socket.emit('document:delta', { docId, delta, source: 'user' });
  }, [socket, connected, docId]);

  // Emit cursor update
  const sendCursor = useCallback((cursor) => {
    if (!socket || !connected) return;
    socket.emit('cursor:update', { docId, cursor });
  }, [socket, connected, docId]);

  // Emit selection
  const sendSelection = useCallback((selection) => {
    if (!socket || !connected) return;
    socket.emit('selection:update', { docId, selection });
  }, [socket, connected, docId]);

  // Send chat message
  const sendChatMessage = useCallback((content) => {
    if (!socket || !connected) return;
    socket.emit('chat:message', { docId, content });
  }, [socket, connected, docId]);

  // Send typing indicator
  const sendTyping = useCallback((isTyping) => {
    if (!socket) return;
    socket.emit('chat:typing', { docId, isTyping });
  }, [socket, docId]);

  // Update title
  const updateTitle = useCallback((title) => {
    if (!socket || !connected) return;
    setDocState(prev => ({ ...prev, title }));
    socket.emit('document:title', { docId, title });
  }, [socket, connected, docId]);

  // Create snapshot
  const createSnapshot = useCallback((label) => {
    if (!socket || !connected) return;
    socket.emit('document:snapshot', { docId, label });
  }, [socket, connected, docId]);

  // Rollback
  const rollback = useCallback((snapshotId) => {
    if (!socket || !connected) return;
    socket.emit('document:rollback', { docId, snapshotId });
  }, [socket, connected, docId]);

  return {
    docState,
    setDocState,
    activeUsers,
    remoteCursors,
    connected,
    syncing,
    typingUsers,
    revisionRef,
    sendDelta,
    sendCursor,
    sendSelection,
    sendChatMessage,
    sendTyping,
    updateTitle,
    createSnapshot,
    rollback,
  };
}
