const express = require("express");
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const authorizedRoles = require("../middlewares/roleMiddleware");
const InventoryController = require('../Controller/InventoryController');

//To add Inventory
router.post(
    '/add',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    InventoryController.addItem
);

//To filter Inventory
router.get(
    '/:storeId/filter',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    InventoryController.filterInventory
)

//To search by name in Inventory
router.get(
    '/:storeId/search',
    verifyToken,
    authorizedRoles("Owner", "manager"),
    InventoryController.searchInventory
)

//To get all Inventory
router.get(
    '/get/:storeId',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    InventoryController.getInventoryItem
);

//To get all Low Inventory
router.get(
    '/get/low-stock/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    InventoryController.getLowStockInventory
);

//To edit Inventory
router.put(
    '/edit/:storeId/:id',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    InventoryController.editInventory
)

//To delete Inventory
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    InventoryController.deleteInventory
);

//To add bulk Inventory
router.post(
    '/:storeId/bulk-items',
    // verifyToken,
    // authorizedRoles('Owner', 'Manager'),
    InventoryController.bulkUpdateInventory
)

module.exports = router;