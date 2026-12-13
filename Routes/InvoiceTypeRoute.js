const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const InvoiceTypeController = require('../Controller/InvoiceTypeController');

const managers = authorizedRoles('Owner', 'Manager');

router.get('/:storeId', verifyToken, managers, storeAccess(), InvoiceTypeController.getInvoiceTypes);
router.post('/:storeId', verifyToken, managers, storeAccess(), InvoiceTypeController.addInvoiceType);
router.put('/:storeId/:id', verifyToken, managers, storeAccess(), InvoiceTypeController.editInvoiceType);
router.delete('/:storeId/:id', verifyToken, managers, storeAccess(), InvoiceTypeController.deleteInvoiceType);

module.exports = router;
