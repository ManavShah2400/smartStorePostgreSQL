const express = require('express');
const router = express.Router();
const verifyToken = require('../Middlewares/uservalidation');
const authorizedRoles = require("../middlewares/roleMiddleware");
const SchduleController = require('../Controller/ScheduleController');

router.post(
    '/create-schedule',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    SchduleController.createScedhule
)

//To get all schedules
router.get(
    '/get/:storeId',
    verifyToken,
    SchduleController.getSchedule

)

//To update schedule
router.put(
    '/:storeId/scheduleId/:id',
    verifyToken,
    SchduleController.editSchedule
)

//Tp delete schedule
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    SchduleController.deleteSchedule
)
module.exports = router;