const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const authorizedRoles = require("../middlewares/roleMiddleware");
const Staffcontroller = require('../Controller/StaffController');

//To create Staff
router.post(
    '/create',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    Staffcontroller.createStaff
)

//To get all staff for a store
router.get(
    '/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    Staffcontroller.getStaff
)

//To edit staff
router.put(
    '/:storeId/staffId/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    Staffcontroller.editStaff
)

//To delete staff
router.delete(
    '/:storeId/staffId/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    Staffcontroller.deleteStaff
)

//To remove staff from store
router.put(
    '/:storeId/remove/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    Staffcontroller.removeStaff
)
module.exports = router;