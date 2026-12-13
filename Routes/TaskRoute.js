const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const TaskController = require('../Controller/TaskController');

//To Search tasks
router.get(
    '/:storeId/search',
    verifyToken,
    storeAccess(),
    TaskController.searchTask
)

//To filter tasks
router.get(
    '/:storeId/filter',
    verifyToken,
    storeAccess(),
    TaskController.filterTask
)

//To create tasks
router.post(
    '/create-task/:storeId',
    verifyToken,
    storeAccess(),
    TaskController.createTask
)

//To get All Tasks
router.get(
    '/get/:storeId',
    verifyToken,
    storeAccess(),
    TaskController.getTask
)

//To Update a Task
router.put(
    '/:storeId/taskId/:id',
    verifyToken,
    storeAccess(),
    TaskController.editTask
)

//to delete task
router.delete(
    '/:storeId/taskId/:id',
    verifyToken,
    storeAccess(),
    TaskController.deleteTask
)

module.exports = router;