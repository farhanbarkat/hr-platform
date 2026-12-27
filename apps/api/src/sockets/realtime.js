let io = null;

export function setRealtimeServer(server) {
  io = server;
}

export function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId}`).emit(event, payload);
}

export function emitToCompany(companyId, event, payload) {
  if (!io || !companyId) return;
  io.to(`company:${companyId}`).emit(event, payload);
}

export function emitApprovalChange(companyId, payload = {}) {
  emitToCompany(companyId, 'approvals:changed', {
    at: new Date().toISOString(),
    ...payload,
  });
}
