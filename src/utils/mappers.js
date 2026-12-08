const { toIso } = require('./dates');

const userToJson = (row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  teamId: row.team_id ?? null,
  teamName: row.team_name ?? null,
});

const caseToJson = (row) => ({
  id: row.id,
  folio: row.folio,
  title: row.title,
  description: row.description,
  status: row.status,
  openedAt: toIso(row.opened_at),
  closedAt: toIso(row.closed_at),
  concludedAt: toIso(row.concluded_at),
  latitude: row.latitude,
  longitude: row.longitude,
  accuracy: row.accuracy_m,
  evidenceCount: Number(row.evidence_count ?? 0),
  photoCount: Number(row.photo_count ?? 0),
  audioCount: Number(row.audio_count ?? 0),
  expertName: row.expert_name ?? null,
  createdAt: toIso(row.created_at),
  updatedAt: toIso(row.updated_at),
});

const assignmentToJson = (row) => ({
  analystId: row.analyst_id,
  analystName: row.analyst_name ?? '',
  assignedAt: toIso(row.assigned_at),
  deliveredAt: toIso(row.delivered_at),
});

const analysisToJson = (row) => ({
  id: row.id,
  evidenceId: row.evidence_id,
  analystId: row.analyst_id,
  analystName: row.analyst_name ?? '',
  type: row.type,
  conclusions: row.conclusions,
  createdAt: toIso(row.created_at),
});

const fileToJson = (row) => ({
  id: row.id,
  mimeType: row.mime_type,
  sizeBytes: row.size_bytes,
  sha256: row.sha256,
  url: `/api/files/${row.id}`,
});

// [analyses]: solo se pasa para supervisor y analista (el perito no ve resultados).
const evidenceToJson = (row, files, analyses) => ({
  id: row.id,
  caseId: row.case_id,
  capturedAt: toIso(row.captured_at),
  latitude: row.latitude,
  longitude: row.longitude,
  accuracy: row.accuracy_m,
  heading: row.heading_deg,
  description: row.description,
  audioDurationMs: row.audio_duration_ms,
  photos: files.filter((f) => f.kind === 'PHOTO').map(fileToJson),
  audio: files.filter((f) => f.kind === 'AUDIO').map(fileToJson)[0] ?? null,
  ...(analyses ? { analyses: analyses.map(analysisToJson) } : {}),
  createdAt: toIso(row.created_at),
});

const memberToJson = (row) => ({
  id: row.id, name: row.name, email: row.email, role: row.role, joinedAt: toIso(row.joined_at ?? row.created_at),
});

const invitationToJson = (row) => ({
  id: row.id,
  code: row.code,
  role: row.role,
  maxUses: row.max_uses,
  usedCount: row.used_count,
  expiresAt: toIso(row.expires_at),
  revokedAt: toIso(row.revoked_at),
  createdAt: toIso(row.created_at),
});

module.exports = {
  userToJson, caseToJson, assignmentToJson, analysisToJson, evidenceToJson, fileToJson, memberToJson, invitationToJson,
};
