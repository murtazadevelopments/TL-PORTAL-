const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const {
  DOC_TYPES,
  resolveDocumentFile,
  writeRelativeFile,
  absoluteFromRelative,
} = require('../services/localStorage');
const { canDownloadDocument, isCnicDocType } = require('../utils/documentAccess');
const { rejectIfAccountDisabled } = require('../utils/accountStatus');
const { ensureStaffKindColumn, ensureLowerStaffExtraColumns } = require('../utils/staffKind');

const DOC_BUCKET = {
  profile: 'profile-pictures',
  cnic_front: 'cnic-documents',
  cnic_back: 'cnic-documents',
  cv: 'cv-documents',
};

/**
 * Local private_uploads is empty on a fresh clone. Pull the object from
 * Supabase Storage (still the backup) and cache it on disk.
 */
async function hydrateMissingFile({ storedPath, docType, userId, user }) {
  const bucket = DOC_BUCKET[docType];
  if (!bucket) return null;

  let supabase;
  try {
    ({ supabase } = require('../config/supabaseClient'));
  } catch (err) {
    console.warn('Supabase client unavailable for document hydrate:', err.message);
    return null;
  }

  const keys = [];
  const add = (k) => {
    const v = String(k || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!v || /^https?:\/\//i.test(v) || keys.includes(v)) return;
    keys.push(v);
  };

  add(storedPath);
  const stems = DOC_TYPES[docType]?.fileStems || [docType];
  const exts =
    docType === 'cv' || docType === 'employment_form'
      ? ['.pdf']
      : ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
  const folders = [`id-${userId}`];
  if (user?.employee_id) folders.push(String(user.employee_id).trim());
  if (user?.username) folders.push(`user-${String(user.username).trim()}`);
  if (userId != null) folders.push(`u${userId}`);
  for (const folder of folders) {
    for (const stem of stems) {
      for (const ext of exts) add(`${folder}/${stem}${ext}`);
    }
  }

  for (const key of keys) {
    const { data, error } = await supabase.storage.from(bucket).download(key);
    if (error || !data) continue;
    const buf = Buffer.from(await data.arrayBuffer());
    const dest =
      storedPath && !/^https?:\/\//i.test(String(storedPath)) ? storedPath : key;
    await writeRelativeFile(dest, buf);
    return absoluteFromRelative(dest);
  }

  return null;
}

/**
 * Auth for document streaming: httpOnly session cookie (preferred for <img>/<a>),
 * or short-lived signed query (?sig=&exp=), or legacy Bearer.
 * Master JWT in ?token= is no longer accepted.
 */
async function documentAuth(req, res, next) {
  try {
    const { attachVerifiedSession } = require('../utils/authSessions');
    const { verifyFileAccess } = require('../utils/signedFileUrls');

    // Signed URL grant (optional; cookie is preferred for same-origin media)
    if (req.query?.sig && req.query?.exp && req.query?.uid) {
      const fileKey = `${req.params.userId || ''}:${req.params.docType || req.params.captureId || ''}`;
      const ok = verifyFileAccess({
        fileKey,
        userId: req.query.uid,
        exp: req.query.exp,
        sig: req.query.sig,
      });
      if (!ok) {
        return res.status(401).json({ message: 'Invalid or expired file link.' });
      }
      req.user = { id: Number(req.query.uid) };
      req.documentAuthVia = 'signed';
    } else {
      await attachVerifiedSession(req, {
        allowBearer: true,
        allowQueryToken: false,
      });
      req.documentAuthVia = req.authVia === 'cookie' ? 'cookie' : 'header';
    }

    const denied = await rejectIfAccountDisabled(req.user.id, res);
    if (denied) return;
    return next();
  } catch (err) {
    if (err.status === 401) {
      return res.status(401).json({
        message: err.message || 'Access denied. No token provided.',
        code: err.code || 'UNAUTHORIZED',
      });
    }
    console.error('documentAuth:', err);
    return res.status(500).json({ message: 'Server error verifying account.' });
  }
}

/**
 * GET /api/documents/:userId/:docType
 * docType: profile | cnic_front | cnic_back | cv | employment_form | staff_extra_1 | staff_extra_2
 */
async function streamDocument(req, res) {
  try {
    const userId = Number(req.params.userId);
    const docType = String(req.params.docType || '').trim();
    const meta = DOC_TYPES[docType];

    if (!Number.isFinite(userId) || userId <= 0 || !meta) {
      return res.status(400).json({ message: 'Invalid document request.' });
    }

    await ensureStaffKindColumn();
    if (docType.startsWith('staff_extra')) {
      await ensureLowerStaffExtraColumns();
    }

    const { rows } = await pool.query(
      `
        SELECT id, username, employee_id, staff_kind, ${meta.column} AS file_path
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [userId]
    );

    const row = rows[0];
    if (!row) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const allowed = await canDownloadDocument(docType, req.user, {
      targetUserId: userId,
      staffKind: row.staff_kind,
    });

    if (!allowed) {
      return res.status(403).json({
        message: 'You do not have permission to view this document.',
      });
    }

    // Block signed/query leaks of CNIC; cookie + in-app Bearer fetch only.
    if (isCnicDocType(docType) && req.documentAuthVia !== 'cookie' && req.documentAuthVia !== 'header') {
      return res.status(403).json({
        message: 'CNIC can only be viewed inside the portal.',
      });
    }

    // Legacy remote URL — redirect (pre-migration safety). Never redirect CNIC.
    if (
      row.file_path &&
      /^https?:\/\//i.test(String(row.file_path)) &&
      !isCnicDocType(docType)
    ) {
      return res.redirect(row.file_path);
    }

    let abs;
    try {
      abs = resolveDocumentFile({
        userId,
        docType,
        storedPath: row.file_path,
        user: row,
      });
    } catch (err) {
      console.error('resolveDocumentFile error:', err.message);
      return res.status(400).json({ message: 'Invalid stored file path.' });
    }

    if (!abs) {
      try {
        abs = await hydrateMissingFile({
          storedPath: row.file_path,
          docType,
          userId,
          user: row,
        });
      } catch (err) {
        console.warn('hydrateMissingFile error:', err.message);
      }
    }

    if (!abs) {
      return res.status(404).json({
        message: 'File missing on server.',
        docType,
        uploadHint: `Expected under private_uploads/id-${userId}/ (${meta.fileStems.join('|')}.*)`,
      });
    }

    const ext = path.extname(abs).toLowerCase();
    const type =
      ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.gif'
              ? 'image/gif'
              : 'image/jpeg';

    if (isCnicDocType(docType)) {
      res.setHeader('Cache-Control', 'private, no-store');
    } else {
      res.setHeader('Cache-Control', 'private, max-age=300');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (isCnicDocType(docType)) {
      res.setHeader('Permissions-Policy', 'display-capture=()');
    }
    res.setHeader('Content-Type', type);
    res.setHeader(
      'Content-Disposition',
      isCnicDocType(docType)
        ? 'inline'
        : `inline; filename="${docType}${ext || ''}"`
    );
    return fs.createReadStream(abs).pipe(res);
  } catch (err) {
    console.error('streamDocument error:', err);
    return res.status(500).json({ message: 'Server error reading document.' });
  }
}

module.exports = {
  documentAuth,
  streamDocument,
};
