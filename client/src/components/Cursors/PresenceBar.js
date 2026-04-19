import React from 'react';
import styles from './PresenceBar.module.css';

export default function PresenceBar({ activeUsers, currentUser }) {
  const others = activeUsers.filter(u => u.userId !== currentUser._id);

  if (others.length === 0) return null;

  return (
    <div className={styles.bar}>
      <span className={styles.label}>
        {others.length} other{others.length !== 1 ? 's' : ''} editing
      </span>
      <div className={styles.users}>
        {others.map((u, i) => (
          <div
            key={u.socketId || i}
            className={styles.avatar}
            style={{ background: u.color }}
            title={u.name}
          >
            {u.name[0].toUpperCase()}
            <span className={styles.pulse} style={{ borderColor: u.color }} />
          </div>
        ))}
      </div>
    </div>
  );
}
