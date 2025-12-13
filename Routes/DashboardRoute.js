const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const authorizedRoles = require("../middlewares/roleMiddleware");
const DashboardController = require('../Controller/DashboardController');


//Dashboard for owner
router.get(
    '/owner/:storeId',
    verifyToken,
    authorizedRoles('Owner'),
    DashboardController.OwnerDashboard
)

module.exports = router;