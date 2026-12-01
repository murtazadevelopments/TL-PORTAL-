const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { signFileUrl } = require('../controllers/filesController');

const router = express.Router();

router.use(authMiddleware);
router.post('/sign', signFileUrl);

module.exports = router;
