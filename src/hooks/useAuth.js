import { useState, useRef, useEffect } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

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
        console.log('[NOTIFICATION]', data);
        window.dispatchEvent(new CustomEvent('app:notification', { detail: data }));
      } catch {}
    });
    es.onerror = (e) => { console.warn('[SSE error]', e); };
    sseRef.current = es;
  };

  const login = async (email, password) => {
    const res = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (data.token) {
      console.log('[LOGIN][RESPONSE]', data);
      setToken(data.token);
      localStorage.setItem('token', data.token);
      setUser({ email });
      openNotificationsStream(email);
      return true;
    }
    return false;
  };

  const register = async (email, password, name) => {
    const res = await fetch(`${API}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name })
    });
    const data = await res.json();
    if (data.success) {
      return await login(email, password);
    }
    return false;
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
