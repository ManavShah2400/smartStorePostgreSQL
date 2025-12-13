const express = require("express");
const multer = require("multer");
const InvoiceController = require("../Controller/InvoiceController");
const verifyToken = require("../Middlewares/uservalidation");
const authorizedRoles = require("../middlewares/roleMiddleware");
// const { TextractClient } = require("@aws-sdk/client-textract");

const router = express.Router();

// Multer Configuration (use memory storage for AWS Textract)
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });

// Textract Client (v3 SDK)
// const textractClient = new TextractClient({
//     region: process.env.AWS_REGION || "us-east-1",
//     credentials: {
//         accessKeyId: process.env.AWS_ACCESS_KEY_ID,
//         secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
//     },
// });

// Upload Invoice
router.post(
    "/upload",
    upload.single("file"), // Use memory storage for consistency
    InvoiceController.uploadInvoice
);

//To macth items from master List
router.post(
    '/match-item',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    InvoiceController.matchItems
);

// Save Invoice
router.post(
    "/save/:storeId",
    verifyToken,
    InvoiceController.saveInvoice
);

// Edit Invoice
router.put(
    "/:storeId/edit/:id",
    verifyToken,
    InvoiceController.editInvoice
);

// Get All Invoices
router.get(
    "/getInvoice/:storeId/:monthYear",
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    InvoiceController.getInvoice
);

// Upload Master Inventory (ensure no conflict with other routers)
router.post(
    "/sync-master-inventory/:storeId",
    upload.single("csvContent"),
    InvoiceController.masterList
);

//To delete Invoice
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    InvoiceController.deleteInvoice
)

module.exports = router;