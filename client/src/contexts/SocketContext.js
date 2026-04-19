import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { user, loading } = useAuth();
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [socketInstance, setSocketInstance] = useState(null);

  const disconnect = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
      setSocketInstance(null);
      setConnected(false);
    }
  }, []);

  useEffect(() => {
    // Wait for auth to finish loading before doing anything
    if (loading) return;

    // If no user, clean up any existing socket
    if (!user) {
      disconnect();
      return;
    }

    const token = localStorage.getItem('token');
    if (!token) {
      disconnect();
      return;
    }

    // Don't create a new socket if one already exists and is connected
    if (socketRef.current && socketRef.current.connected) return;

    // Clean up any stale socket before creating a new one
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    const socket = io(process.env.REACT_APP_SOCKET_URL || 'http://localhost:5000', {
      auth: { token },
      // Try websocket first, fall back to polling
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 20000,
      // Send token on reconnect attempts too
      autoConnect: true,
    });

    socket.on('connect', () => {
      setConnected(true);
      setSocketInstance(socket);
      console.log('[Socket] Connected:', socket.id);
    });

    socket.on('disconnect', (reason) => {
      setConnected(false);
      console.log('[Socket] Disconnected:', reason);
      // If server closed the connection, don't auto-reconnect immediately
      if (reason === 'io server disconnect') {
        setTimeout(() => socket.connect(), 1000);
      }
    });

    socket.on('connect_error', (err) => {
      setConnected(false);
      console.error('[Socket] Connect error:', err.message);
    });

    socket.on('reconnect', (attempt) => {
      console.log('[Socket] Reconnected after', attempt, 'attempts');
      setConnected(true);
    });

    socket.on('reconnect_attempt', (attempt) => {
      // Refresh token on reconnect in case it changed
      const freshToken = localStorage.getItem('token');
      if (freshToken) {
        socket.auth = { token: freshToken };
      }
      console.log('[Socket] Reconnect attempt', attempt);
    });

    socketRef.current = socket;
    setSocketInstance(socket);

    return () => {
      console.log('[Socket] Cleaning up socket');
      socket.off('connect');
      socket.off('disconnect');
      socket.off('connect_error');
      socket.off('reconnect');
      socket.off('reconnect_attempt');
      socket.disconnect();
      socketRef.current = null;
      setSocketInstance(null);
      setConnected(false);
    };
  // Only re-run when user logs in/out or auth finishes loading
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id, loading]);

  return (
    <SocketContext.Provider value={{ socket: socketInstance, connected }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
