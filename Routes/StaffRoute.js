const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const Staffcontroller = require('../Controller/StaffController');

//To create Staff
router.post(
    '/create',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess((req) => req.body?.storeId),
    Staffcontroller.createStaff
)

//To get all staff for a store
router.get(
    '/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    Staffcontroller.getStaff
)

//To edit staff
router.put(
    '/:storeId/staffId/:id',
    verifyToken,
    // Everyone can edit their own profile; the controller limits Employees to themselves
    authorizedRoles('Owner', 'Manager', 'Employee'),
    storeAccess(),
    Staffcontroller.editStaff
)

//To delete staff
router.delete(
    '/:storeId/staffId/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    Staffcontroller.deleteStaff
)

//To remove staff from store
router.put(
    '/:storeId/remove/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    Staffcontroller.removeStaff
)
module.exports = router;