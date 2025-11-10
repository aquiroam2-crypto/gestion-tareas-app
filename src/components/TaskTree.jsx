import React, { useState } from 'react';

// Función auxiliar para construir el árbol de dependencias
function buildTaskTree(tasks, dependencies) {
  const map = {};
  tasks.forEach(t => map[t.id] = { ...t, children: [] });
  dependencies.forEach(dep => {
    if (map[dep.dependsOn]) {
      map[dep.dependsOn].children.push(map[dep.taskId]);
    }
  });
  // Raíces: tareas que no dependen de ninguna otra
  const roots = tasks.filter(t => !dependencies.some(dep => dep.taskId === t.id)).map(t => map[t.id]);
  return roots;
}

function renderTree(nodes, level = 0) {
  return nodes.map(node => (
    <div key={node.id} style={{
      marginLeft: level * 24,
      border: '1px solid #ccc',
      borderRadius: 8,
      padding: 16,
      marginBottom: 16,
      background: '#f4f8ff',
      boxShadow: '0 2px 8px #e0e0e0'
    }}>
      <div style={{ fontWeight: 'bold', fontSize: 18, marginBottom: 8 }}>{node.title || 'Sin título'}</div>
      <div style={{ marginBottom: 8 }}><b>Fecha máxima de entrega:</b> {node.dueDate || node.deadline || 'Sin fecha'}</div>
      {node.pdf && (
        <div style={{ marginBottom: 8 }}>
          <b>Archivo PDF:</b>
          <div style={{ border: '1px solid #aaa', borderRadius: 4, padding: 8, background: '#fff', marginTop: 4 }}>
            <iframe
              src={"/uploads/" + node.pdf}
              title={(node.title || 'Tarea') + " PDF"}
              width="100%"
              height="300px"
              style={{ border: 'none' }}
            />
            <div>
              <a href={"/uploads/" + node.pdf} target="_blank" rel="noopener noreferrer">Descargar PDF</a>
            </div>
          </div>
        </div>
      )}
      <div style={{ marginBottom: 8 }}><b>Comentario:</b> {node.comment || 'Sin comentario'}</div>
      {node.children.length > 0 && renderTree(node.children, level + 1)}
    </div>
  ));
}

// Componente para mostrar el árbol de tareas y dependencias
const TaskTree = ({ tasks, dependencies }) => {
  const [showImages, setShowImages] = useState(false);
  const tree = buildTaskTree(tasks, dependencies);

  // Ejemplo de imágenes y tipos de árbol (puedes cambiar las URLs y tipos)
  const treeImages = [
    {
      src: '/public/tree1.png',
      name: 'Árbol de Dependencias',
      type: 'Tipo: Jerárquico'
    },
    {
      src: '/public/tree2.png',
      name: 'Árbol de Tareas',
      type: 'Tipo: Binario'
    }
  ];

  return (
    <div>
      <h2>Árbol de Tareas y Dependencias</h2>
      {renderTree(tree)}
      <button
        style={{
          margin: '24px 0',
          padding: '8px 16px',
          background: 'linear-gradient(90deg, #00fff7 0%, #a020f0 100%)',
          color: '#fff',
          border: 'none',
          borderRadius: '8px',
          cursor: 'pointer',
          fontWeight: 'bold'
        }}
        onClick={() => setShowImages(!showImages)}
      >
        {showImages ? 'Ocultar imágenes de árboles' : 'Ver imágenes de árboles'}
      </button>
      {showImages && (
        <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap' }}>
          {treeImages.map((img, idx) => (
            <div
              key={idx}
              style={{
                border: '4px solid',
                borderImage: 'linear-gradient(90deg, #00fff7 0%, #a020f0 100%) 1',
                borderRadius: '16px',
                padding: '16px',
                background: '#181828',
                textAlign: 'center',
                width: '220px',
                boxShadow: '0 2px 16px #a020f088'
              }}
            >
              <div style={{ fontWeight: 'bold', color: '#00fff7', marginBottom: '8px' }}>{img.name}</div>
              <div style={{ color: '#a020f0', marginBottom: '8px' }}>{img.type}</div>
              <img
                src={img.src}
                alt={img.name}
                style={{ width: '180px', height: '120px', objectFit: 'cover', borderRadius: '8px', border: '2px solid #a020f0' }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TaskTree;
