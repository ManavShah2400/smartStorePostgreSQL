const express = require("express");
const router = express.Router();
const verifyToken = require("../Middlewares/uservalidation");
const authorizedRoles = require("../Middlewares/roleMiddleware");
const storeAccess = require('../Middlewares/storeAccess');
const storeController = require('../Controller/StoreController');


// Only Owner and Manager can create store details
router.post(
  "/create",
  verifyToken,
  authorizedRoles("Owner", "Manager"),
  storeController.createStore
);

// Business types and modules (for setup screens)
router.get("/catalog", verifyToken, storeController.getCatalog);

// Business type + switched-on modules, readable by every member of the store
router.get(
  "/:storeId/setup",
  verifyToken,
  storeAccess(),
  storeController.getStoreSetup
);

// Get stores for each owner
router.get(
    "/:ownerId",
    verifyToken,
    authorizedRoles("Owner", "Manager"),
    storeController.getStoreDetails
);

//Get a particular store
router.get(
  '/storeId/:id',
  verifyToken,
  authorizedRoles('Owner', 'Manager'),
  storeAccess((req) => req.params.id),
  storeController.getStoreById
)

//To edit store
router.put(
  '/storeId/:id',
  verifyToken,
  authorizedRoles('Owner', 'Manager'),
  storeAccess((req) => req.params.id),
  storeController.updateStore
)

module.exports = router;
