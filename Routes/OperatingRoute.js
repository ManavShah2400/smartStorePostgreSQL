const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const OperatingCostController = require('../Controller/OperationalCostController');

//To add cost
router.post(
    '/add/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    OperatingCostController.addOperatingCost
)

//To get cost list
router.get(
    '/getCost/:storeId/:monthYear',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    OperatingCostController.getOperatingCost
)

//To edit cost 
router.put(
    '/:storeId/edit/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    OperatingCostController.editOperatingCost
)

//Delete Cost
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    OperatingCostController.deleteOperatingCost
)

module.exports = router;