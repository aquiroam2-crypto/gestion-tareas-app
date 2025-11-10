import { useState, useEffect } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

export function useGroupRole(email, groupId) {
  const [role, setRole] = useState('member');

  useEffect(() => {
    if (!email || !groupId) return;
    let active = true;
    const fetchRole = () =>
      fetch(`${API}/groups`)
        .then(res => res.json())
        .then(groups => {
          if (!active) return;
          const group = groups.find(g => g.id === groupId);
          if (group) {
            const member = group.members.find(m => m.email === email);
            setRole(member ? member.role : 'member');
          }
        })
        .catch(() => {});
    fetchRole();
    const t = setInterval(fetchRole, 3000);
    return () => { active = false; clearInterval(t); };
  }, [email, groupId]);

  return role;
}
