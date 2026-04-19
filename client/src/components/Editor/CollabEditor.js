import React, { useEffect, useRef, useCallback } from 'react';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import styles from './CollabEditor.module.css';

const TOOLBAR_OPTIONS = [
  [{ header: [1, 2, 3, false] }],
  ['bold', 'italic', 'underline', 'strike'],
  [{ color: [] }, { background: [] }],
  [{ list: 'ordered' }, { list: 'bullet' }],
  [{ indent: '-1' }, { indent: '+1' }],
  [{ align: [] }],
  ['blockquote', 'code-block'],
  ['link'],
  ['clean'],
];

export default function CollabEditor({
  docId, docState, remoteCursors, currentUser, canEdit,
  onDelta, onCursor, onSelection,
}) {
  const editorRef = useRef(null);
  const quillRef = useRef(null);
  const isRemoteChange = useRef(false);
  const cursorModules = useRef({});

  // Initialize Quill
  useEffect(() => {
    if (!editorRef.current || quillRef.current) return;

    const quill = new Quill(editorRef.current, {
      theme: 'snow',
      readOnly: !canEdit,
      placeholder: canEdit ? 'Start writing...' : 'Read-only document',
      modules: {
        toolbar: canEdit ? TOOLBAR_OPTIONS : false,
        history: { delay: 1000, maxStack: 500, userOnly: true },
      },
    });

    quillRef.current = quill;

    // Load initial content
    if (docState.delta && docState.delta.ops && docState.delta.ops.length > 0) {
      isRemoteChange.current = true;
      quill.setContents(docState.delta);
      isRemoteChange.current = false;
    } else if (docState.content) {
      isRemoteChange.current = true;
      quill.setText(docState.content);
      isRemoteChange.current = false;
    }

    // Listen for local changes
    quill.on('text-change', (delta, oldDelta, source) => {
      if (source !== 'user' || isRemoteChange.current) return;
      const fullDelta = quill.getContents();
      onDelta(fullDelta);
    });

    // Listen for selection changes (cursor movement)
    quill.on('selection-change', (range, oldRange, source) => {
      if (source !== 'user') return;
      if (range) {
        onCursor({ index: range.index, length: range.length });
        onSelection(range);
      }
    });

    return () => {
      quill.off('text-change');
      quill.off('selection-change');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apply remote delta changes
  useEffect(() => {
    const quill = quillRef.current;
    if (!quill || !docState.delta) return;

    const currentContents = quill.getContents();
    const currentJSON = JSON.stringify(currentContents);
    const incomingJSON = JSON.stringify(docState.delta);

    if (currentJSON === incomingJSON) return;

    isRemoteChange.current = true;
    const selection = quill.getSelection();
    quill.setContents(docState.delta, 'silent');
    if (selection) {
      quill.setSelection(selection.index, selection.length, 'silent');
    }
    isRemoteChange.current = false;
  }, [docState.delta]);

  // Update read-only state
  useEffect(() => {
    const quill = quillRef.current;
    if (!quill) return;
    quill.enable(canEdit);
  }, [canEdit]);

  // Draw remote cursors
  const drawCursors = useCallback(() => {
    const quill = quillRef.current;
    if (!quill) return;

    // Remove stale cursor elements
    const existing = editorRef.current?.querySelectorAll('.remote-cursor-el');
    existing?.forEach(el => el.remove());

    Object.entries(remoteCursors).forEach(([socketId, cursorInfo]) => {
      if (!cursorInfo.cursor) return;
      const { index } = cursorInfo.cursor;
      const { name, color } = cursorInfo;

      try {
        const bounds = quill.getBounds(index);
        if (!bounds) return;

        const cursorEl = document.createElement('div');
        cursorEl.className = 'remote-cursor-el';
        cursorEl.style.cssText = `
          position: absolute;
          left: ${bounds.left}px;
          top: ${bounds.top}px;
          height: ${bounds.height}px;
          width: 2px;
          background: ${color};
          pointer-events: none;
          z-index: 100;
          transition: left 0.1s, top 0.1s;
        `;

        const labelEl = document.createElement('div');
        labelEl.style.cssText = `
          position: absolute;
          top: -20px;
          left: 0;
          background: ${color};
          color: white;
          font-size: 10px;
          font-weight: 600;
          padding: 2px 6px;
          border-radius: 3px;
          white-space: nowrap;
          font-family: 'Sora', sans-serif;
        `;
        labelEl.textContent = name;
        cursorEl.appendChild(labelEl);

        const editorEl = editorRef.current?.querySelector('.ql-editor');
        if (editorEl) {
          editorEl.style.position = 'relative';
          editorEl.appendChild(cursorEl);
        }
      } catch (e) {
        // Ignore cursor rendering errors
      }
    });
  }, [remoteCursors]);

  useEffect(() => {
    drawCursors();
  }, [drawCursors]);

  return (
    <div className={styles.wrapper}>
      <div className={styles.editorContainer} ref={editorRef} />
    </div>
  );
}
