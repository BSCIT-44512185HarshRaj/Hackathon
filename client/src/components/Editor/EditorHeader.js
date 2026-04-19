import React, { useState, useRef, useEffect } from 'react';
import styles from './EditorHeader.module.css';

export default function EditorHeader({
  title, docId, connected, canEdit, activeUsers, currentUser,
  onTitleChange, onBack, onToggleChat, onToggleSidebar, showChat, showSidebar,
}) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [localTitle, setLocalTitle] = useState(title);
  const titleRef = useRef(null);

  useEffect(() => { setLocalTitle(title); }, [title]);

  const handleTitleBlur = () => {
    setEditingTitle(false);
    if (localTitle.trim() && localTitle !== title) {
      onTitleChange(localTitle.trim() || 'Untitled');
    }
  };

  const handleTitleKeyDown = (e) => {
    if (e.key === 'Enter') titleRef.current?.blur();
    if (e.key === 'Escape') { setLocalTitle(title); titleRef.current?.blur(); }
  };

  const otherUsers = activeUsers.filter(u => u.userId !== currentUser._id);

  return (
    <header className={styles.header}>
      <div className={styles.left}>
        <button className={styles.backBtn} onClick={onBack} title="Back to dashboard">
          ←
        </button>
        <span className={styles.divider} />

        {editingTitle && canEdit ? (
          <input
            ref={titleRef}
            className={styles.titleInput}
            value={localTitle}
            onChange={e => setLocalTitle(e.target.value)}
            onBlur={handleTitleBlur}
            onKeyDown={handleTitleKeyDown}
            autoFocus
            maxLength={200}
          />
        ) : (
          <h1
            className={`${styles.title} ${canEdit ? styles.titleEditable : ''}`}
            onClick={() => canEdit && setEditingTitle(true)}
            title={canEdit ? 'Click to edit title' : title}
          >
            {localTitle || 'Untitled Document'}
          </h1>
        )}

        <div className={`${styles.statusDot} ${connected ? styles.online : styles.offline}`}
          title={connected ? 'Connected' : 'Reconnecting...'} />
      </div>

      <div className={styles.right}>
        {/* Active users */}
        {otherUsers.length > 0 && (
          <div className={styles.users}>
            {otherUsers.slice(0, 5).map((u, i) => (
              <div
                key={u.socketId || i}
                className={styles.userAvatar}
                style={{ background: u.color, zIndex: 10 - i }}
                title={`${u.name} is editing`}
              >
                {u.name[0].toUpperCase()}
              </div>
            ))}
            {otherUsers.length > 5 && (
              <div className={styles.userAvatarMore}>+{otherUsers.length - 5}</div>
            )}
          </div>
        )}

        <button
          className={`${styles.iconBtn} ${showSidebar ? styles.active : ''}`}
          onClick={onToggleSidebar}
          title="Document info & history"
        >
          ☰
        </button>

        <button
          className={`${styles.iconBtn} ${showChat ? styles.active : ''}`}
          onClick={onToggleChat}
          title="Team chat"
        >
          💬
        </button>
      </div>
    </header>
  );
}
