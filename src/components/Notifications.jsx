import React, { useEffect, useMemo, useRef, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

function typeLabel(type) {
  switch (type) {
    case 'task_created': return 'Nueva tarea';
    case 'submission_uploaded': return 'Nueva entrega';
    case 'grade_assigned': return 'Calificación';
    case 'login': return 'Inicio de sesión';
    default: return 'Notificación';
  }
}

function typeEmoji(type) {
  switch (type) {
    case 'task_created': return '🆕';
    case 'submission_uploaded': return '📤';
    case 'grade_assigned': return '✅';
    case 'login': return '🔐';
    default: return '🔔';
  }
}

export default function Notifications({ email }) {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const sseRef = useRef(null);

  // Escuchar eventos globales (otro stream)
  useEffect(() => {
    const handler = (e) => {
      const n = e.detail;
      setItems(prev => [n, ...prev.filter(x => x.id !== n.id)]);
    };
    window.addEventListener('app:notification', handler);
    return () => window.removeEventListener('app:notification', handler);
  }, []);

  const unread = useMemo(() => items.filter(i => !i.read).length, [items]);

  useEffect(() => {
    if (!email) return;
    let mounted = true;
    // carga inicial
    (async () => {
      try {
        const res = await fetch(`${API}/notifications?email=${encodeURIComponent(email)}`);
        const data = await res.json();
        if (!mounted) return;
        setItems(Array.isArray(data) ? data : []);
      } catch {}
    })();
    // stream SSE
    const es = new EventSource(`${API}/notifications/stream?email=${encodeURIComponent(email)}`);
    es.addEventListener('notification', (evt) => {
      try {
        const n = JSON.parse(evt.data);
        setItems(prev => [n, ...prev.filter(x => x.id !== n.id)]);
      } catch {}
    });
    es.onerror = () => { /* reconnection handled by browser */ };
    sseRef.current = es;
    return () => { mounted = false; if (sseRef.current) { sseRef.current.close(); sseRef.current = null; } };
  }, [email]);

  const markRead = async (id) => {
    try {
      await fetch(`${API}/notifications/${id}/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      setItems(prev => prev.map(i => i.id === id ? { ...i, read: true } : i));
    } catch {}
  };

  const markAll = async () => {
    try {
      await fetch(`${API}/notifications/read-all`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      setItems(prev => prev.map(i => ({ ...i, read: true })));
    } catch {}
  };

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button onClick={() => setOpen(v => !v)} style={{ position: 'relative' }}>
        🔔
        {unread > 0 && (
          <span style={{ position: 'absolute', top: -6, right: -6, background: '#e11d48', color: 'white', borderRadius: '999px', padding: '2px 6px', fontSize: 12 }}>{unread}</span>
        )}
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, marginTop: 8, width: 320, maxHeight: 360, overflowY: 'auto', background: '#141722', border: '1px solid #2b2e42', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,.4)', zIndex: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderBottom: '1px solid #2b2e42' }}>
            <div style={{ fontWeight: 600 }}>Notificaciones</div>
            <button onClick={markAll} disabled={unread === 0} style={{ fontSize: 12 }}>Marcar todas</button>
          </div>
          {items.length === 0 && <div style={{ padding: 12, opacity: .75 }}>Sin notificaciones</div>}
          {items.map(n => (
            <div key={n.id} onClick={() => markRead(n.id)} style={{ display: 'flex', gap: 8, padding: '10px 12px', cursor: 'pointer', background: n.read ? 'transparent' : '#1a1f2d' }}>
              <div style={{ fontSize: 18 }}>{typeEmoji(n.type)}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{typeLabel(n.type)}</div>
                <div style={{ fontSize: 13, opacity: .9 }}>{n.message}</div>
                <div style={{ fontSize: 11, opacity: .6, marginTop: 2 }}>{new Date(n.createdAt).toLocaleString()}</div>
              </div>
              {!n.read && <div style={{ fontSize: 10, alignSelf: 'center', background: '#00a3ff', color: 'white', borderRadius: 6, padding: '2px 6px' }}>Nuevo</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
