import React from 'react';

// Componente para mostrar el árbol de estructura (módulos/funcionalidades)
const StructureTree = ({ structure }) => {
  return (
    <div>
      <h2>Árbol de Estructura</h2>
      {/* Aquí iría la visualización tipo árbol para estructura */}
      <pre>{JSON.stringify(structure, null, 2)}</pre>
    </div>
  );
};

export default StructureTree;
