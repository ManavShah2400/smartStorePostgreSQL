const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const SalesAndProfileController = require('../Controller/SalesReportController');

router.get(
    '/getTotal/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    SalesAndProfileController.getExpenseSummary
)

//To upload sales
router.post(
    '/upload/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    SalesAndProfileController.addSales
)

//To edit
router.put(
    '/:storeId/edit/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    SalesAndProfileController.editSales
)

//To delete a Sale
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    SalesAndProfileController.deleteSales
)

module.exports = router;