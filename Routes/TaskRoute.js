const express = require('express');
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const authorizedRoles = require("../middlewares/roleMiddleware");
const TaskController = require('../Controller/TaskController');

//To Search tasks
router.get(
    '/:storeId/search',
    verifyToken,
    TaskController.searchTask
)

//To filter tasks
router.get(
    '/:storeId/filter',
    verifyToken,
    TaskController.filterTask
)

//To create tasks
router.post(
    '/create-task/:storeId',
    verifyToken,
    TaskController.createTask
)

//To get All Tasks
router.get(
    '/get/:storeId',
    verifyToken,
    TaskController.getTask
)

//To Update a Task
router.put(
    '/:storeId/taskId/:id',
    verifyToken,
    TaskController.editTask
)

//to delete task
router.delete(
    '/:storeId/taskId/:id',
    verifyToken,
    TaskController.deleteTask
)

module.exports = router;