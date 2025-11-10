import { useState, useRef, useEffect } from 'react';

const API = import.meta.env.VITE_API_URL || '/api';

export function useAuth() {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const sseRef = useRef(null);

  const openNotificationsStream = (email) => {
    if (sseRef.current) { sseRef.current.close(); sseRef.current = null; }
    if (!email) return;
    const es = new EventSource(`${API}/notifications/stream?email=${encodeURIComponent(email)}`);
    es.onmessage = () => { /* keep-alive */ };
    es.addEventListener('notification', (evt) => {
      try {
        const data = JSON.parse(evt.data);
        window.dispatchEvent(new CustomEvent('app:notification', { detail: data }));
      } catch {}
    });
    es.onerror = () => {};
    sseRef.current = es;
  };

  const login = async (email, password) => {
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      if (!res.ok) {
        let err = {}; try { err = await res.json(); } catch {}
        return { ok: false, message: err.error || `Error ${res.status}` };
      }
      const data = await res.json();
      if (data?.token) {
        setToken(data.token);
        localStorage.setItem('token', data.token);
        setUser({ email });
        openNotificationsStream(email);
        return { ok: true };
      }
      return { ok: false, message: 'Respuesta inválida' };
    } catch (e) {
      return { ok: false, message: 'Error de red' };
    }
  };

  const register = async (email, password, name) => {
    try {
      const res = await fetch(`${API}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name })
      });
      if (!res.ok) {
        let err = {}; try { err = await res.json(); } catch {}
        return { ok: false, message: err.error || `Error ${res.status}` };
      }
      const data = await res.json();
      if (data?.success) {
        return await login(email, password);
      }
      return { ok: false, message: 'Respuesta inválida' };
    } catch (e) {
      return { ok: false, message: 'Error de red' };
    }
  };

  const logout = () => {
    setUser(null);
    setToken('');
    localStorage.removeItem('token');
    if (sseRef.current) { sseRef.current.close(); sseRef.current = null; }
  };

  useEffect(() => { return () => { if (sseRef.current) sseRef.current.close(); }; }, []);

  return { user, token, login, logout, register };
}
