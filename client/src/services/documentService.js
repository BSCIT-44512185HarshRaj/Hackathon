import api from './api';

export const documentService = {
  getAll: (params) => api.get('/documents', { params }),
  getById: (id) => api.get(`/documents/${id}`),
  create: (data) => api.post('/documents', data),
  update: (id, data) => api.patch(`/documents/${id}`, data),
  delete: (id) => api.delete(`/documents/${id}`),

  addCollaborator: (id, email, role) =>
    api.post(`/documents/${id}/collaborators`, { email, role }),
  removeCollaborator: (id, userId) =>
    api.delete(`/documents/${id}/collaborators/${userId}`),

  getHistory: (id) => api.get(`/documents/${id}/history`),
  rollback: (id, snapshotId) =>
    api.post(`/documents/${id}/history/${snapshotId}/rollback`),
};
