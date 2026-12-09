import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjects } from '../../contexts/ProjectContext.jsx';
import './NewProjectModal.css';

function NewProjectModal({ onClose }) {
  const { addProject } = useProjects();
  const navigate = useNavigate();
  const [projectName, setProjectName] = useState('');
  const [error, setError] = useState('');

  const handleCreate = async () => {
    const name = projectName.trim() || 'My Resume';

    try {
      const project = await addProject(name, '');
      onClose();
      if (project?.id) {
        navigate(`/project/${project.id}`);
      }
    } catch (err) {
      setError(err.message || 'Failed to create project');
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') handleCreate();
    if (e.key === 'Escape') onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>New Resume Project</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="modal-body">
          <div className="form-group">
            <label htmlFor="project-name">Project / Resume Name</label>
            <input
              id="project-name"
              type="text"
              value={projectName}
              onChange={e => { setProjectName(e.target.value); setError(''); }}
              onKeyDown={handleKeyDown}
              placeholder="e.g. Software Engineer Resume, Google Application..."
              autoFocus
              className={error ? 'has-error' : ''}
            />
            {error && <span className="form-error">{error}</span>}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-create" onClick={handleCreate}>Create Project</button>
        </div>
      </div>
    </div>
  );
}

export default NewProjectModal;
