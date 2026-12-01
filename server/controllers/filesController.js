const { signFileAccess } = require('../utils/signedFileUrls');
const { canDownloadDocument } = require('../utils/documentAccess');
const pool = require('../config/db');
const { writeAuditLog } = require('../utils/auditLog');

/**
 * POST /api/files/sign
 * Body: { userId, docType }
 * Returns a short-lived signed URL for cases where cookies are not sent
 * (rare with same-origin). Prefer plain /api/documents/... with cookie auth.
 */
async function signFileUrl(req, res) {
  try {
    const userId = Number(req.body?.userId);
    const docType = String(req.body?.docType || '').trim();
    if (!Number.isFinite(userId) || userId <= 0 || !docType) {
      return res.status(400).json({ message: 'userId and docType are required.' });
    }

    const { rows } = await pool.query(
      `SELECT id, staff_kind FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const allowed = await canDownloadDocument(docType, req.user, {
      targetUserId: userId,
      staffKind: rows[0].staff_kind,
    });
    if (!allowed) {
      return res.status(403).json({ message: 'You do not have permission to view this document.' });
    }

    // CNIC must stay in-app (cookie/header), not shareable signed links.
    if (docType === 'cnic_front' || docType === 'cnic_back') {
      return res.status(403).json({
        message: 'CNIC can only be viewed inside the portal.',
      });
    }

    const fileKey = `${userId}:${docType}`;
    const grant = signFileAccess({
      fileKey,
      userId: req.user.id,
      ttlSeconds: 60,
    });
    const url = `/api/documents/${userId}/${encodeURIComponent(docType)}?sig=${grant.sig}&exp=${grant.exp}&uid=${grant.userId}`;

    try {
      await writeAuditLog({
        actorId: req.user.id,
        actorUsername: req.user.username,
        action: 'file_url_signed',
        targetTable: 'users',
        targetId: userId,
        reason: `Signed ${docType} URL (60s)`,
      });
    } catch {
      /* ignore */
    }

    return res.json({ url, expiresAt: grant.exp });
  } catch (err) {
    console.error('signFileUrl error:', err);
    return res.status(500).json({ message: 'Server error signing file URL.' });
  }
}

module.exports = { signFileUrl };
