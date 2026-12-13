const express = require('express');
const router = express.Router();
const AuthController = require('../Controller/AuthController');
const verifyToken = require('../Middlewares/uservalidation');
const { signupValidation, loginValidation } = require('../Middlewares/AuthValidation');


router.post('/signup', signupValidation, AuthController.signup);
router.post('/login', loginValidation, AuthController.login);
router.post('/forgot', AuthController.forgotPassword);
router.post('/reset-password', AuthController.resetPassword);
router.get('/getUser/:id', verifyToken, AuthController.getUserDetails)

module.exports = router;