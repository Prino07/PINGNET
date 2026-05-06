// src/pages/notes.jsx
// Notes page - DB-backed sticky notes with categories, templates, and export

import React, { useState, useCallback, useMemo } from 'react';
import { useNotes, useAppContext } from '../context/AppContext';
import * as api from '../lib/api';
import { NOTE_TEMPLATES, createTemplatedNote, exportNoteToMarkdown } from '../lib/workbench';

const COLORS = ['#fef3c7', '#fce7f3', '#dbeafe', '#d1fae5', '#ede9fe', '#fee2e2', '#f3f4f6', '#fef9c3'];
const TEMPLATE_META = {
    'signal-map': { accent: '#19D1E6', glyph: 'SM' },
    'decision-log': { accent: '#0f766e', glyph: 'DL' },
    'handoff-note': { accent: '#7c3aed', glyph: 'HN' },
};

function summarizeNoteContent(content, max = 140) {
    const text = String(content || '').replace(/\s+/g, ' ').trim();
    if (!text) return 'No details yet. Open this note to add context.';
    return text.length > max ? `${text.slice(0, max - 1)}...` : text;
}

function formatNoteDate(value) {
    if (!value) return 'Today';
    try {
        return new Date(value).toLocaleDateString([], {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        });
    } catch {
        return 'Today';
    }
}

export default function NotesPage() {
    const { localUser } = useAppContext();
    const { notes, loading, save, remove, togglePin } = useNotes();
    const [editing, setEditing] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('all');

    const categories = useMemo(() => {
        const set = new Set(notes.map(note => note.category || '').filter(Boolean));
        return ['all', ...Array.from(set)];
    }, [notes]);

    const filtered = useMemo(() => {
        let list = [...notes];
        if (selectedCategory !== 'all') list = list.filter(note => (note.category || '') === selectedCategory);
        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            list = list.filter(note =>
                String(note.title || '').toLowerCase().includes(query) ||
                String(note.content || '').toLowerCase().includes(query)
            );
        }
        return list.sort((a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;

            const aTime = new Date(a.updated_at || a.created_at || 0).getTime();
            const bTime = new Date(b.updated_at || b.created_at || 0).getTime();
            if (aTime !== bTime) return bTime - aTime;

            return String(a.title || '').localeCompare(String(b.title || ''));
        });
    }, [notes, selectedCategory, searchQuery]);

    const noteStats = useMemo(() => ({
        total: notes.length,
        pinned: notes.filter(note => note.pinned).length,
        categories: Math.max(categories.length - 1, 0),
        captures: notes.filter(note => ['Chat Captures', 'Chat Snapshots'].includes(note.category || '')).length,
    }), [notes, categories]);

    const workspaceSummary = useMemo(() => {
        if (searchQuery) return `${filtered.length} matching notes for "${searchQuery}".`;
        if (selectedCategory !== 'all') return `${filtered.length} notes currently grouped under ${selectedCategory}.`;
        if (notes.length === 0) return 'Start with a template or capture a moment from chat to build your workspace.';
        return `${noteStats.captures} chat captures saved and ${noteStats.pinned} priority notes pinned for quick access.`;
    }, [filtered.length, noteStats.captures, noteStats.pinned, notes.length, searchQuery, selectedCategory]);

    const startNew = useCallback(() => {
        setEditing({ id: '', title: '', content: '', color: '#fef3c7', pinned: false, category: '' });
    }, []);

    const openTemplate = useCallback((template) => {
        setEditing(createTemplatedNote(template, {
            localUserName: localUser?.username || 'You',
        }));
    }, [localUser]);

    const handleSave = useCallback(async () => {
        if (!editing || !editing.title.trim()) return;
        const id = editing.id || await api.generateUuid();
        await save({
            id,
            title: editing.title.trim(),
            content: editing.content || '',
            color: editing.color,
            pinned: editing.pinned,
            category: editing.category || '',
            created_at: editing.created_at || undefined,
        });
        setEditing(null);
    }, [editing, save]);

    const handleDelete = useCallback(async (id) => {
        await remove(id);
        if (editing?.id === id) setEditing(null);
    }, [remove, editing]);

    const handleExport = useCallback((note) => {
        exportNoteToMarkdown(note);
    }, []);

    return (
        <div className="notes-page">
            <div className="notes-toolbar">
                <h2>Notes</h2>
                <div className="notes-toolbar-right">
                    <div className="notes-search">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="11" cy="11" r="8" />
                            <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                        <input
                            placeholder="Search notes..."
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                        />
                    </div>
                    <button className="btn-primary" onClick={startNew}>+ New Note</button>
                </div>
            </div>

            <div className="notes-workbench">
                <div className="notes-workbench-copy">
                    <span className="notes-workbench-eyebrow">Private Workbench</span>
                    <h3>Keep captures, decisions, and handoffs in one clean system.</h3>
                    <p>{workspaceSummary}</p>
                </div>
                <div className="notes-workbench-stats">
                    <div className="notes-workbench-stat">
                        <span>Total notes</span>
                        <strong>{noteStats.total}</strong>
                    </div>
                    <div className="notes-workbench-stat">
                        <span>Pinned</span>
                        <strong>{noteStats.pinned}</strong>
                    </div>
                    <div className="notes-workbench-stat">
                        <span>Categories</span>
                        <strong>{noteStats.categories}</strong>
                    </div>
                    <div className="notes-workbench-stat">
                        <span>Chat captures</span>
                        <strong>{noteStats.captures}</strong>
                    </div>
                </div>
            </div>

            {categories.length > 1 && (
                <div className="notes-categories">
                    {categories.map(category => (
                        <button
                            key={category}
                            className={`cat-chip ${selectedCategory === category ? 'active' : ''}`}
                            onClick={() => setSelectedCategory(category)}
                        >
                            {category === 'all' ? 'All' : category}
                        </button>
                    ))}
                </div>
            )}

            <div className="notes-templates-shell">
                <div className="notes-section-heading">
                    <div>
                        <div className="notes-section-eyebrow">Starter Deck</div>
                        <h3>Begin with structure already built in</h3>
                    </div>
                    <span>{NOTE_TEMPLATES.length} premium starters</span>
                </div>

                <div className="notes-templates-strip">
                    {NOTE_TEMPLATES.map(template => {
                        const meta = TEMPLATE_META[template.id] || { accent: '#19D1E6', glyph: 'NT' };

                        return (
                            <button
                                key={template.id}
                                className="note-template-card"
                                style={{ '--template-accent': meta.accent }}
                                onClick={() => openTemplate(template)}
                            >
                                <div className="note-template-topline">
                                    <span className="note-template-glyph">{meta.glyph}</span>
                                    <span className="note-template-category">{template.category}</span>
                                </div>
                                <span className="note-template-label">{template.label}</span>
                                <span className="note-template-description">{template.description}</span>
                                <span className="note-template-cta">Use template</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="notes-grid">
                {loading && <div className="empty-state-sm">Loading...</div>}
                {!loading && filtered.length === 0 && (
                    <div className="notes-empty">
                        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="1">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="16" y1="13" x2="8" y2="13" />
                            <line x1="16" y1="17" x2="8" y2="17" />
                        </svg>
                        <p>No notes yet - click <strong>+ New Note</strong> or start from a template.</p>
                    </div>
                )}

                {filtered.map(note => (
                    <div
                        key={note.id}
                        className="note-card"
                        style={{ background: note.color || '#fef3c7' }}
                        onClick={() => setEditing({ ...note })}
                    >
                        <div className="note-card-header">
                            <span className="note-card-title">{note.title}</span>
                            <div className="note-card-actions">
                                <button
                                    className={`icon-btn-sm ${note.pinned ? 'pinned' : ''}`}
                                    title="Pin"
                                    onClick={e => {
                                        e.stopPropagation();
                                        togglePin(note.id);
                                    }}
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M12 17v5" />
                                        <path d="M6 4v6l-3 3h18l-3-3V4" />
                                    </svg>
                                </button>
                                <button
                                    className="icon-btn-sm"
                                    title="Export as Markdown"
                                    onClick={e => {
                                        e.stopPropagation();
                                        handleExport(note);
                                    }}
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                        <polyline points="7 10 12 15 17 10" />
                                        <line x1="12" y1="15" x2="12" y2="3" />
                                    </svg>
                                </button>
                                <button
                                    className="icon-btn-sm"
                                    title="Delete"
                                    onClick={e => {
                                        e.stopPropagation();
                                        handleDelete(note.id);
                                    }}
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <polyline points="3 6 5 6 21 6" />
                                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                        <div className="note-card-topline">
                            <div className="note-card-tags">
                                {note.pinned && <span className="note-card-flag">Pinned</span>}
                                {note.category && <span className="note-cat-tag">{note.category}</span>}
                            </div>
                            <span className="note-date">{formatNoteDate(note.updated_at || note.created_at)}</span>
                        </div>
                        <p className="note-card-content">
                            {summarizeNoteContent(note.content)}
                        </p>
                        <div className="note-card-footer">
                            <span className="note-card-footnote">{note.pinned ? 'Priority note' : 'Workspace note'}</span>
                            <span className="note-card-footnote">Markdown ready</span>
                        </div>
                    </div>
                ))}
            </div>

            {editing && (
                <div className="modal-overlay" onClick={() => setEditing(null)}>
                    <div className="note-editor-modal" onClick={e => e.stopPropagation()}>
                        <div className="note-editor-head">
                            <div>
                                <div className="note-editor-eyebrow">{editing.id ? 'Editing note' : 'New note'}</div>
                                <div className="note-editor-preview">{editing.title.trim() || 'Untitled note'}</div>
                            </div>
                            <button
                                className={`note-pin-toggle ${editing.pinned ? 'active' : ''}`}
                                onClick={() => setEditing(prev => ({ ...prev, pinned: !prev.pinned }))}
                            >
                                {editing.pinned ? 'Pinned' : 'Pin note'}
                            </button>
                        </div>
                        <input
                            className="note-editor-title"
                            placeholder="Note title..."
                            value={editing.title}
                            onChange={e => setEditing(prev => ({ ...prev, title: e.target.value }))}
                            autoFocus
                        />
                        <textarea
                            className="note-editor-content"
                            placeholder="Write something..."
                            value={editing.content}
                            onChange={e => setEditing(prev => ({ ...prev, content: e.target.value }))}
                            rows={10}
                        />
                        <input
                            className="note-editor-category"
                            placeholder="Category (optional)"
                            value={editing.category || ''}
                            onChange={e => setEditing(prev => ({ ...prev, category: e.target.value }))}
                        />
                        <div className="note-editor-label">Card color</div>
                        <div className="note-color-row">
                            {COLORS.map(color => (
                                <button
                                    key={color}
                                    className={`color-dot ${editing.color === color ? 'active' : ''}`}
                                    style={{ background: color }}
                                    onClick={() => setEditing(prev => ({ ...prev, color }))}
                                />
                            ))}
                        </div>
                        <div className="modal-actions">
                            {editing.id && (
                                <button className="btn-secondary" onClick={() => handleExport(editing)}>Export</button>
                            )}
                            <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                            <button className="btn-primary" onClick={handleSave} disabled={!editing.title.trim()}>Save</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
