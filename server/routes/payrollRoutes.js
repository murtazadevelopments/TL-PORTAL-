const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { requirePermission } = require('../middleware/permissions');
const { getEmployeeBanking } = require('../controllers/payrollBankingController');

const router = express.Router();

router.use(authMiddleware);

router.get(
  '/employees/:id/banking',
  requirePermission('payroll:banking'),
  getEmployeeBanking
);

module.exports = router;
