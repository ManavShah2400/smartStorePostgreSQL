const express = require('express');
const router = express.Router();
const verifyToken = require('../Middlewares/uservalidation');
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require('../Middlewares/roleMiddleware');
const ActivityController = require('../Controller/ActivityController');

const managers = [verifyToken, authorizedRoles('Owner', 'Manager'), storeAccess()];

// One day of the store: summary + timeline. ?date=YYYY-MM-DD&tz=America/New_York
router.get('/:storeId', ...managers, ActivityController.getDay);
router.post('/:storeId/notes', ...managers, ActivityController.addNote);
router.delete('/:storeId/notes/:noteId', ...managers, ActivityController.deleteNote);
router.post('/:storeId/email', ...managers, ActivityController.emailSummary);

module.exports = router;
