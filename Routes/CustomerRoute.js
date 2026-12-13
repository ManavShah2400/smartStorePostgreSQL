const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const CustomerController = require('../Controller/CustomerController');

// Every store member can look up and manage customers, as in the old backend
router.get('/:storeId', verifyToken, storeAccess(), CustomerController.getCustomers);
router.get('/:storeId/search', verifyToken, storeAccess(), CustomerController.searchCustomers);
router.post('/:storeId', verifyToken, storeAccess(), CustomerController.addCustomer);
router.put('/:storeId/:id', verifyToken, storeAccess(), CustomerController.editCustomer);
router.delete('/:storeId/:id', verifyToken, storeAccess(), CustomerController.deleteCustomer);

module.exports = router;
