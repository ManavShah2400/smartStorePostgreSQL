const express = require('express');
const multer = require('multer');
const verifyToken = require('../Middlewares/uservalidation');
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require('../Middlewares/roleMiddleware');
const Scan = require('../Controller/InvoiceScanController');
const Dept = require('../Controller/DepartmentController');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const managers = [verifyToken, authorizedRoles('Owner', 'Manager'), storeAccess()];

// Departments and their target margins
router.get('/:storeId/departments', ...managers, Dept.list);
router.post('/:storeId/departments', ...managers, Dept.create);
router.put('/:storeId/departments/:id', ...managers, Dept.update);
router.delete('/:storeId/departments/:id', ...managers, Dept.remove);

// Scans
router.post('/:storeId', ...managers, upload.single('file'), Scan.scan);
router.get('/:storeId', ...managers, Scan.list);
router.get('/:storeId/:id', ...managers, Scan.get);
router.delete('/:storeId/:id', ...managers, Scan.remove);
router.post('/:storeId/:id/apply', ...managers, Scan.apply);

module.exports = router;
