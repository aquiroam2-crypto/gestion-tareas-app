import { useState, useEffect } from 'react';

export function useGroupRole(email, groupId) {
  const [role, setRole] = useState('member');

  useEffect(() => {
    if (!email || !groupId) return;
    fetch(`http://localhost:4000/api/groups`)
      .then(res => res.json())
      .then(groups => {
        const group = groups.find(g => g.id === groupId);
        if (group) {
          const member = group.members.find(m => m.email === email);
          setRole(member ? member.role : 'member');
        }
      });
  }, [email, groupId]);

  return role;
}
