const express = require('express');
const router = express.Router();
const verifyToken = require('../Middlewares/uservalidation');
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const SchduleController = require('../Controller/ScheduleController');

router.post(
    '/create-schedule',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess((req) => req.body?.storeId),
    SchduleController.createScedhule
)

//To get all schedules
router.get(
    '/get/:storeId',
    verifyToken,
    storeAccess(),
    SchduleController.getSchedule

)

//To update schedule
router.put(
    '/:storeId/scheduleId/:id',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess(),
    SchduleController.editSchedule
)

//Tp delete schedule
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess(),
    SchduleController.deleteSchedule
)
module.exports = router;