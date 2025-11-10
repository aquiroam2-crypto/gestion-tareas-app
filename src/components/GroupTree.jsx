import React from 'react';

// Componente para mostrar el árbol de grupos/equipos
const GroupTree = ({ groups }) => {
  return (
    <div>
      <h2>Árbol de Grupos y Equipos</h2>
      {/* Aquí iría la visualización tipo árbol para grupos */}
      <pre>{JSON.stringify(groups, null, 2)}</pre>
    </div>
  );
};

export default GroupTree;
