import React, { useState } from 'react';
import { formatDistanceToNow, format } from 'date-fns';
import { documentService } from '../../services/documentService';
import { useToast } from '../../contexts/ToastContext';
import styles from './SidebarPanel.module.css';

const TABS = [
  { id: 'users', label: '👥 People' },
  { id: 'history', label: '🕐 History' },
  { id: 'info', label: 'ℹ Info' },
];

export default function SidebarPanel({
  docId, docState, activeUsers, currentUser, canEdit,
  onCreateSnapshot, onRollback, onClose,
}) {
  const [tab, setTab] = useState('users');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');
  const [inviting, setInviting] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const toast = useToast();

  const isOwner = docState.role === 'owner';

  const handleInvite = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    try {
      await documentService.addCollaborator(docId, inviteEmail.trim(), inviteRole);
      toast.success(`Invited ${inviteEmail}`);
      setInviteEmail('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to invite user');
    } finally {
      setInviting(false);
    }
  };

  const handleRemove = async (userId, name) => {
    if (!window.confirm(`Remove ${name}?`)) return;
    try {
      await documentService.removeCollaborator(docId, userId);
      toast.success('Collaborator removed');
    } catch {
      toast.error('Failed to remove collaborator');
    }
  };

  const handleSnapshot = (e) => {
    e.preventDefault();
    onCreateSnapshot(snapshotLabel.trim() || undefined);
    setSnapshotLabel('');
  };

  const handleRollback = (snapshot) => {
    if (!window.confirm(`Roll back to "${snapshot.label}"? Current content will be saved as a checkpoint.`)) return;
    onRollback(snapshot._id);
  };

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <span className={styles.panelTitle}>Document</span>
        <button className={styles.closeBtn} onClick={onClose}>✕</button>
      </div>

      <div className={styles.tabs}>
        {TABS.map(t => (
          <button
            key={t.id}
            className={`${styles.tab} ${tab === t.id ? styles.activeTab : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className={styles.content}>
        {/* ── PEOPLE TAB ── */}
        {tab === 'users' && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>Active Now ({activeUsers.length})</div>
            {activeUsers.map((u, i) => (
              <div key={u.socketId || i} className={styles.userRow}>
                <div className={styles.userAvatar} style={{ background: u.color }}>
                  {u.name[0].toUpperCase()}
                  <span className={styles.onlineBadge} />
                </div>
                <div className={styles.userInfo}>
                  <span className={styles.userName}>
                    {u.name} {u.userId === currentUser._id ? '(you)' : ''}
                  </span>
                  <span className={styles.userRole}>{u.role || 'collaborator'}</span>
                </div>
              </div>
            ))}

            {docState.collaborators?.length > 0 && (
              <>
                <div className={styles.sectionTitle} style={{ marginTop: 16 }}>
                  Collaborators ({docState.collaborators.length})
                </div>
                {docState.collaborators.map((c, i) => {
                  const isActive = activeUsers.some(u => u.userId === c.user?._id?.toString());
                  return (
                    <div key={i} className={styles.userRow}>
                      <div className={styles.userAvatar} style={{ background: c.user?.color || '#666' }}>
                        {(c.user?.name || '?')[0].toUpperCase()}
                        {isActive && <span className={styles.onlineBadge} />}
                      </div>
                      <div className={styles.userInfo}>
                        <span className={styles.userName}>{c.user?.name || c.user?.email}</span>
                        <span className={`${styles.roleBadge} ${styles[c.role]}`}>{c.role}</span>
                      </div>
                      {isOwner && (
                        <button
                          className={styles.removeBtn}
                          onClick={() => handleRemove(c.user?._id, c.user?.name)}
                          title="Remove"
                        >✕</button>
                      )}
                    </div>
                  );
                })}
              </>
            )}

            {(isOwner || canEdit) && (
              <form className={styles.inviteForm} onSubmit={handleInvite}>
                <div className={styles.sectionTitle} style={{ marginTop: 16 }}>Invite People</div>
                <input
                  className={styles.inviteInput}
                  type="email"
                  placeholder="Email address"
                  value={inviteEmail}
                  onChange={e => setInviteEmail(e.target.value)}
                />
                <select
                  className={styles.roleSelect}
                  value={inviteRole}
                  onChange={e => setInviteRole(e.target.value)}
                >
                  <option value="viewer">Viewer</option>
                  <option value="commenter">Commenter</option>
                  <option value="editor">Editor</option>
                </select>
                <button type="submit" className={styles.inviteBtn} disabled={inviting}>
                  {inviting ? 'Inviting...' : 'Invite'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* ── HISTORY TAB ── */}
        {tab === 'history' && (
          <div className={styles.section}>
            {canEdit && (
              <form className={styles.snapshotForm} onSubmit={handleSnapshot}>
                <div className={styles.sectionTitle}>Create Snapshot</div>
                <input
                  className={styles.inviteInput}
                  placeholder="Snapshot label (optional)"
                  value={snapshotLabel}
                  onChange={e => setSnapshotLabel(e.target.value)}
                  maxLength={100}
                />
                <button type="submit" className={styles.inviteBtn}>
                  📸 Save Snapshot
                </button>
              </form>
            )}

            <div className={styles.sectionTitle} style={{ marginTop: 16 }}>
              Version History ({docState.snapshots?.length || 0})
            </div>

            {(!docState.snapshots || docState.snapshots.length === 0) && (
              <div className={styles.emptyHist}>No snapshots yet</div>
            )}

            {[...(docState.snapshots || [])].reverse().map((snap, i) => (
              <div key={snap._id || i} className={styles.snapshotRow}>
                <div className={styles.snapIcon}>📄</div>
                <div className={styles.snapInfo}>
                  <span className={styles.snapLabel}>{snap.label || `Version ${i + 1}`}</span>
                  <span className={styles.snapMeta}>
                    Rev {snap.revision} ·{' '}
                    {snap.createdAt
                      ? formatDistanceToNow(new Date(snap.createdAt), { addSuffix: true })
                      : 'unknown'}
                  </span>
                  {snap.createdBy?.name && (
                    <span className={styles.snapAuthor}>by {snap.createdBy.name}</span>
                  )}
                </div>
                {canEdit && (
                  <button
                    className={styles.rollbackBtn}
                    onClick={() => handleRollback(snap)}
                    title="Restore this version"
                  >
                    ↩ Restore
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── INFO TAB ── */}
        {tab === 'info' && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>Document Info</div>

            <div className={styles.infoGrid}>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Revision</span>
                <span className={styles.infoValue}>#{docState.revision}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Visibility</span>
                <span className={`${styles.infoValue} ${styles.visTag}`} data-vis={docState.visibility}>
                  {docState.visibility}
                </span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Your role</span>
                <span className={`${styles.infoValue} ${styles.roleBadge} ${styles[docState.role]}`}>
                  {docState.role}
                </span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Collaborators</span>
                <span className={styles.infoValue}>{docState.collaborators?.length || 0}</span>
              </div>
              <div className={styles.infoItem}>
                <span className={styles.infoLabel}>Snapshots</span>
                <span className={styles.infoValue}>{docState.snapshots?.length || 0}</span>
              </div>
            </div>

            <div className={styles.sectionTitle} style={{ marginTop: 20 }}>OT Engine</div>
            <div className={styles.engineInfo}>
              <div className={styles.engineItem}>
                <span className={styles.engineLabel}>Algorithm</span>
                <span className={styles.engineValue}>Operational Transform</span>
              </div>
              <div className={styles.engineItem}>
                <span className={styles.engineLabel}>Transport</span>
                <span className={styles.engineValue}>WebSocket (Socket.IO)</span>
              </div>
              <div className={styles.engineItem}>
                <span className={styles.engineLabel}>Format</span>
                <span className={styles.engineValue}>Quill Delta</span>
              </div>
              <div className={styles.engineItem}>
                <span className={styles.engineLabel}>Conflict resolution</span>
                <span className={styles.engineValue}>Server-authoritative OT</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
