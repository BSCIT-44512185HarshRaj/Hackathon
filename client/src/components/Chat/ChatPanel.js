import React, { useState, useRef, useEffect } from 'react';
import { formatDistanceToNow } from 'date-fns';
import styles from './ChatPanel.module.css';

export default function ChatPanel({
  messages, currentUser, activeUsers, typingUsers,
  onSend, onTyping, onClose,
}) {
  const [input, setInput] = useState('');
  const messagesEndRef = useRef(null);
  const typingTimerRef = useRef(null);
  const [isTyping, setIsTyping] = useState(false);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setInput('');
    handleTypingStop();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInputChange = (e) => {
    setInput(e.target.value);
    if (!isTyping) {
      setIsTyping(true);
      onTyping(true);
    }
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(handleTypingStop, 1500);
  };

  const handleTypingStop = () => {
    setIsTyping(false);
    onTyping(false);
    clearTimeout(typingTimerRef.current);
  };

  const typingNames = Object.values(typingUsers);

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.title}>💬 Team Chat</span>
        <div className={styles.headerRight}>
          <span className={styles.onlineCount}>
            {activeUsers.length} online
          </span>
          <button className={styles.closeBtn} onClick={onClose}>✕</button>
        </div>
      </div>

      <div className={styles.messages}>
        {messages.length === 0 && (
          <div className={styles.empty}>
            <span>👋</span>
            <p>No messages yet. Say hello!</p>
          </div>
        )}
        {messages.map((msg, i) => {
          const isOwn = msg.user?._id === currentUser._id ||
            msg.user?.toString() === currentUser._id;
          const isSameUser = i > 0 &&
            (messages[i - 1].user?._id === msg.user?._id ||
              messages[i - 1].user?.toString() === msg.user?._id);

          return (
            <div
              key={msg._id || i}
              className={`${styles.message} ${isOwn ? styles.own : ''} ${isSameUser ? styles.grouped : ''}`}
            >
              {!isOwn && !isSameUser && (
                <div
                  className={styles.avatar}
                  style={{ background: msg.user?.color || '#4f8ef7' }}
                  title={msg.user?.name}
                >
                  {(msg.user?.name || '?')[0].toUpperCase()}
                </div>
              )}
              {!isOwn && isSameUser && <div className={styles.avatarSpacer} />}

              <div className={styles.bubble}>
                {!isOwn && !isSameUser && (
                  <div className={styles.senderName}>{msg.user?.name}</div>
                )}
                <div className={styles.content}>{msg.content}</div>
                <div className={styles.time}>
                  {msg.timestamp
                    ? formatDistanceToNow(new Date(msg.timestamp), { addSuffix: true })
                    : 'just now'}
                </div>
              </div>
            </div>
          );
        })}

        {typingNames.length > 0 && (
          <div className={styles.typing}>
            <span className={styles.typingDots}>
              <span /><span /><span />
            </span>
            <span className={styles.typingText}>
              {typingNames.length === 1
                ? `${typingNames[0]} is typing`
                : `${typingNames.slice(0, -1).join(', ')} and ${typingNames[typingNames.length - 1]} are typing`}
            </span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className={styles.inputArea}>
        <textarea
          className={styles.input}
          placeholder="Type a message... (Enter to send)"
          value={input}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          rows={1}
          maxLength={2000}
        />
        <button
          className={styles.sendBtn}
          onClick={handleSend}
          disabled={!input.trim()}
        >
          ➤
        </button>
      </div>
    </div>
  );
}
