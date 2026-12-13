const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const DashboardController = require('../Controller/DashboardController');


//Dashboard for owner
router.get(
    '/owner/:storeId',
    verifyToken,
    authorizedRoles('Owner'),
    storeAccess(),
    DashboardController.OwnerDashboard
)

module.exports = router;