import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { documentService } from '../../services/documentService';
import { formatDistanceToNow } from 'date-fns';
import styles from './Dashboard.module.css';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  const fetchDocs = useCallback(async () => {
    try {
      const res = await documentService.getAll({ search: search || undefined });
      setDocs(res.data.data);
    } catch (err) {
      toast.error('Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [search, toast]);

  useEffect(() => {
    const t = setTimeout(fetchDocs, 300);
    return () => clearTimeout(t);
  }, [fetchDocs]);

  const createDoc = async () => {
    setCreating(true);
    try {
      const res = await documentService.create({ title: 'Untitled Document' });
      navigate(`/doc/${res.data.data._id}`);
    } catch {
      toast.error('Failed to create document');
      setCreating(false);
    }
  };

  const deleteDoc = async (e, id) => {
    e.stopPropagation();
    if (!window.confirm('Delete this document?')) return;
    try {
      await documentService.delete(id);
      setDocs(prev => prev.filter(d => d._id !== id));
      toast.success('Document deleted');
    } catch {
      toast.error('Failed to delete document');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className={styles.container}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <span className={styles.logo}>⚡ CollabEngine</span>
        </div>
        <div className={styles.headerRight}>
          <div className={styles.userBadge}>
            <span className={styles.userAvatar} style={{ background: user.color }}>
              {user.name[0].toUpperCase()}
            </span>
            <span className={styles.userName}>{user.name}</span>
          </div>
          <button className={styles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      {/* Main */}
      <main className={styles.main}>
        <div className={styles.topBar}>
          <div>
            <h1 className={styles.pageTitle}>My Projects</h1>
            <p className={styles.pageSubtitle}>
              {docs.length} document{docs.length !== 1 ? 's' : ''}
            </p>
          </div>
          <div className={styles.actions}>
            <input
              className={styles.searchInput}
              placeholder="Search documents..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <button className={styles.createBtn} onClick={createDoc} disabled={creating}>
              {creating ? '...' : '+ New Document'}
            </button>
          </div>
        </div>

        {loading ? (
          <div className={styles.loadingState}>
            {[1, 2, 3].map(i => <div key={i} className={styles.skeleton} />)}
          </div>
        ) : docs.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>📄</span>
            <h3>No documents yet</h3>
            <p>Create your first document to start collaborating</p>
            <button className={styles.createBtn} onClick={createDoc}>
              + Create Document
            </button>
          </div>
        ) : (
          <div className={styles.grid}>
            {docs.map(doc => (
              <div
                key={doc._id}
                className={styles.card}
                onClick={() => navigate(`/doc/${doc._id}`)}
              >
                <div className={styles.cardHeader}>
                  <span className={styles.docIcon}>📝</span>
                  <div className={styles.cardMeta}>
                    <span className={styles.visibilityBadge} data-vis={doc.visibility}>
                      {doc.visibility}
                    </span>
                    {doc.owner._id === user._id && (
                      <button
                        className={styles.deleteBtn}
                        onClick={e => deleteDoc(e, doc._id)}
                        title="Delete"
                      >✕</button>
                    )}
                  </div>
                </div>

                <h3 className={styles.docTitle}>{doc.title || 'Untitled'}</h3>

                <div className={styles.cardFooter}>
                  <div className={styles.ownerInfo}>
                    <span
                      className={styles.ownerAvatar}
                      style={{ background: doc.owner.color }}
                    >
                      {doc.owner.name[0].toUpperCase()}
                    </span>
                    <span className={styles.ownerName}>
                      {doc.owner._id === user._id ? 'You' : doc.owner.name}
                    </span>
                  </div>
                  <span className={styles.timeAgo}>
                    {formatDistanceToNow(new Date(doc.updatedAt), { addSuffix: true })}
                  </span>
                </div>

                {doc.collaborators?.length > 0 && (
                  <div className={styles.collaborators}>
                    {doc.collaborators.slice(0, 4).map((c, i) => (
                      <span
                        key={i}
                        className={styles.collabAvatar}
                        style={{ background: c.user?.color, zIndex: 10 - i }}
                        title={c.user?.name}
                      >
                        {c.user?.name?.[0]?.toUpperCase()}
                      </span>
                    ))}
                    {doc.collaborators.length > 4 && (
                      <span className={styles.collabMore}>+{doc.collaborators.length - 4}</span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
