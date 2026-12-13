import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { API_URL } from '../../services/api';
import './NotificationBell.css';

export function NotificationBell() {
  const { token, currentUser } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const refreshFeed = useRef(null);
  const unread = items.filter(n => !n.read).length;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setItems([]); setOpen(false); setLoading(true); setError('');
    async function refresh() {
      try {
        const res = await fetch(`${API_URL}/notifications`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error?.message || 'Unable to load notifications.');
        if (active) { setItems(body.data); setError(''); }
      } catch (err) { if (active && err.name !== 'AbortError') setError(err.message); }
      finally { if (active) setLoading(false); }
    }
    refreshFeed.current = refresh;
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { active = false; refreshFeed.current = null; controller.abort(); clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [token, currentUser?.id, currentUser?._id]);

  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!root.current?.contains(e.target)) setOpen(false); };
    const escape = e => { if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);

  async function markRead(ids) {
    if (!ids.length) return true;
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/notifications/read`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
      if (!res.ok) throw new Error('Unable to mark notifications as read. Please try again.');
      setItems(previous => previous.map(n => ids.includes(n.id) ? { ...n, read: true } : n));
      setError(''); return true;
    } catch (err) { setError(err.message); return false; }
    finally { setSaving(false); }
  }

  return <div className="notification-bell" ref={root}>
    <button ref={trigger} className="notification-trigger" aria-label={`Notifications, ${unread} unread`} aria-expanded={open} aria-controls="notification-panel" onClick={() => { if (!open) refreshFeed.current?.(); setOpen(v => !v); }}>
      <span aria-hidden="true">🔔</span> Notifications {unread > 0 && <span className="notification-count">{unread}</span>}
    </button>
    {open && <section className="notification-panel" id="notification-panel" aria-label="Notifications">
      <div className="notification-heading"><strong>Notifications</strong><button disabled={!unread || saving} onClick={() => markRead(items.filter(n => !n.read).map(n => n.id))}>Mark all read</button></div>
      {error && <p role="alert" className="notification-message">{error}</p>}
      {loading ? <p className="notification-message">Loading notifications…</p> : items.length === 0 && !error ? <p className="notification-message">You're all caught up. Updates will appear here.</p> : <ul>{items.map(n => <li key={n.id} className={n.read ? '' : 'notification-unread'}>
        <button disabled={saving} onClick={async () => { if (n.read || await markRead([n.id])) { setOpen(false); navigate(n.href); } }}>
          <strong>{!n.read && <span aria-label="Unread">● </span>}{n.title}</strong>
          <span>{n.message}</span><time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString()}</time>
        </button>
        {!n.read && <button className="notification-mark" disabled={saving} onClick={() => markRead([n.id])}>Mark read</button>}
      </li>)}</ul>}
    </section>}
  </div>;
}
