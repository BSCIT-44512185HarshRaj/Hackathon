import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useCollaboration } from '../../hooks/useCollaboration';
import { useAuth } from '../../contexts/AuthContext';
import CollabEditor from './CollabEditor';
import EditorHeader from './EditorHeader';
import ChatPanel from '../Chat/ChatPanel';
import SidebarPanel from '../Sidebar/SidebarPanel';
import PresenceBar from '../Cursors/PresenceBar';
import styles from './EditorPage.module.css';

export default function EditorPage() {
  const { docId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [showChat, setShowChat] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);

  const collab = useCollaboration(docId);

  const {
    docState, activeUsers, remoteCursors, connected, syncing,
    typingUsers, sendDelta, sendCursor, sendSelection,
    sendChatMessage, sendTyping, updateTitle, createSnapshot, rollback,
  } = collab;

  const canEdit = ['owner', 'editor'].includes(docState.role);

  if (syncing) {
    return (
      <div className={styles.loadingScreen}>
        <div className={styles.loadingSpinner} />
        <p>Connecting to document...</p>
      </div>
    );
  }

  return (
    <div className={styles.layout}>
      <EditorHeader
        title={docState.title}
        docId={docId}
        connected={connected}
        canEdit={canEdit}
        activeUsers={activeUsers}
        currentUser={user}
        onTitleChange={updateTitle}
        onBack={() => navigate('/')}
        onToggleChat={() => setShowChat(p => !p)}
        onToggleSidebar={() => setShowSidebar(p => !p)}
        showChat={showChat}
        showSidebar={showSidebar}
      />

      <div className={styles.body}>
        {showSidebar && (
          <SidebarPanel
            docId={docId}
            docState={docState}
            activeUsers={activeUsers}
            currentUser={user}
            canEdit={canEdit}
            onCreateSnapshot={createSnapshot}
            onRollback={rollback}
            onClose={() => setShowSidebar(false)}
          />
        )}

        <div className={styles.editorWrapper}>
          <CollabEditor
            docId={docId}
            docState={docState}
            remoteCursors={remoteCursors}
            currentUser={user}
            canEdit={canEdit}
            onDelta={sendDelta}
            onCursor={sendCursor}
            onSelection={sendSelection}
          />
        </div>

        {showChat && (
          <ChatPanel
            messages={docState.chatMessages}
            currentUser={user}
            activeUsers={activeUsers}
            typingUsers={typingUsers}
            onSend={sendChatMessage}
            onTyping={sendTyping}
            onClose={() => setShowChat(false)}
          />
        )}
      </div>
    </div>
  );
}
