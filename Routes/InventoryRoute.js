const express = require("express");
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require("../Middlewares/roleMiddleware");
const InventoryController = require('../Controller/InventoryController');

//To add Inventory
router.post(
    '/add',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess((req) => req.body?.store_id),
    InventoryController.addItem
);

//To filter Inventory
router.get(
    '/:storeId/filter',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess(),
    InventoryController.filterInventory
)

//To search by name in Inventory
router.get(
    '/:storeId/search',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess(),
    InventoryController.searchInventory
)

//To get all Inventory
router.get(
    '/get/:storeId',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess(),
    InventoryController.getInventoryItem
);

//To get all Low Inventory
router.get(
    '/get/low-stock/:storeId',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    InventoryController.getLowStockInventory
);

//To edit Inventory
router.put(
    '/edit/:storeId/:id',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess(),
    InventoryController.editInventory
)

//To delete Inventory
router.delete(
    '/:storeId/delete/:id',
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeAccess(),
    InventoryController.deleteInventory
);

//To add bulk Inventory
router.post(
    '/:storeId/bulk-items',
    verifyToken,
    authorizedRoles('Owner', 'Manager'),
    storeAccess(),
    InventoryController.bulkUpdateInventory
)

module.exports = router;