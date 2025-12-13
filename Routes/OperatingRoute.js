const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const authorizedRoles = require("../middlewares/roleMiddleware");
const OperatingCostController = require('../Controller/OperationalCostController');

//To add cost
router.post(
    '/add/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    OperatingCostController.addOperatingCost
)

//To get cost list
router.get(
    '/getCost/:storeId/:monthYear',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    OperatingCostController.getOperatingCost
)

//To edit cost 
router.put(
    '/:storeId/edit/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    OperatingCostController.editOperatingCost
)

//Delete Cost
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    OperatingCostController.deleteOperatingCost
)

module.exports = router;