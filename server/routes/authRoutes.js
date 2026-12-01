const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const {
  authCredentialLimiter,
  authIpCeilingLimiter,
  authResetLimiter,
  authLooseLimiter,
} = require('../middleware/authRateLimit');
const {
  signup,
  login,
  logout,
  forgotUsername,
  forgotPassword,
  resetPassword,
  changePassword,
} = require('../controllers/authController');
const {
  listCredentials,
  deleteCredential,
  hasCredential,
  registerOptions,
  registerVerify,
  loginOptions,
  loginVerify,
} = require('../controllers/webauthnController');
const { signupUpload } = require('../middleware/uploadMiddleware');
const { attachVerifiedSession } = require('../utils/authSessions');

const router = express.Router();

router.post('/signup', authLooseLimiter, signupUpload, signup);
router.post('/login', ...authCredentialLimiter, login);
router.post('/logout', async (req, res) => {
  try {
    await attachVerifiedSession(req, { allowBearer: true, allowQueryToken: false });
  } catch {
    /* already signed out / expired — still clear cookie */
  }
  return logout(req, res);
});
router.post('/forgot-username', authLooseLimiter, forgotUsername);
router.post('/forgot-password', authResetLimiter, authIpCeilingLimiter, forgotPassword);
router.post('/reset-password', authResetLimiter, resetPassword);
router.post('/change-password', authMiddleware, changePassword);

// WebAuthn / biometric (optional)
router.get('/webauthn/has-credential', authLooseLimiter, hasCredential);
router.get('/webauthn/credentials', authMiddleware, listCredentials);
router.delete('/webauthn/credentials/:id', authMiddleware, deleteCredential);
router.post('/webauthn/register-options', authMiddleware, registerOptions);
router.post('/webauthn/register-verify', authMiddleware, registerVerify);
router.post('/webauthn/login-options', authLooseLimiter, loginOptions);
router.post('/webauthn/login-verify', ...authCredentialLimiter, loginVerify);

module.exports = router;
