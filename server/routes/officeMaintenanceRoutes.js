const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const {
  isCeoOrManagerRole,
  loadAdminPermissionAccess,
} = require('../middleware/permissions');
const { officeMaintenancePhotoUpload } = require('../middleware/uploadMiddleware');
const ctrl = require('../controllers/officeMaintenanceController');

const OFFICE_MAINTENANCE_KEY = 'office:maintenance';

function normalizeRole(role) {
  return String(role || '')
    .trim()
    .toLowerCase();
}

/** CEO / manager always; admins only when assigned office:maintenance. */
async function requireOfficeMaintenance(req, res, next) {
  try {
    const role = normalizeRole(req.user?.role);
    if (isCeoOrManagerRole(role)) return next();
    if (role === 'admin') {
      const access = await loadAdminPermissionAccess(req.user.id);
      if (access.permissions.includes(OFFICE_MAINTENANCE_KEY)) return next();
    }
    return res.status(403).json({
      message: 'Office maintenance is only available to persons assigned this permission.',
    });
  } catch (err) {
    console.error('office maintenance access error:', err);
    return res.status(500).json({ message: 'Failed to check access.' });
  }
}

const router = express.Router();

router.use(authMiddleware);
router.use(requireOfficeMaintenance);

router.get('/access', ctrl.getAccess);
router.get('/resolve/person/:personRef', ctrl.resolvePersonRef);
router.get('/resolve/place/:placeRef', ctrl.resolvePlaceRef);
router.get('/assignees', ctrl.listAssignees);
router.patch('/assignees/:userId', ctrl.updateAssignee);
router.get('/assignees/:userId', ctrl.getAssigneeDashboard);
router.post(
  '/assignees/:userId/checks',
  officeMaintenancePhotoUpload,
  ctrl.createCheck
);
router.get('/assignees/:userId/checks/:checkId/photo', ctrl.getCheckPhoto);
router.get('/assignees/:userId/places', ctrl.listPlaces);
router.post('/assignees/:userId/places', ctrl.createPlace);

router.patch('/places/:placeId', ctrl.updatePlace);
router.delete('/places/:placeId', ctrl.deletePlace);
router.get('/places/:placeId', ctrl.getPlaceDashboard);
router.post(
  '/places/:placeId/checks',
  officeMaintenancePhotoUpload,
  ctrl.createPlaceCheck
);
router.get('/places/:placeId/checks/:checkId/photo', ctrl.getPlaceCheckPhoto);

module.exports = router;
