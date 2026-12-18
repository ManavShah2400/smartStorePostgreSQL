const express = require('express');
const router = express.Router();
const verifyToken = require('../Middlewares/uservalidation');
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require('../Middlewares/roleMiddleware');
const C = require('../Controller/LotteryController');

// Every store member can count tickets, receive/activate packs and enter the terminal report.
// Deleting and the monthly report are for owners and managers.
const member = [verifyToken, storeAccess()];
const manager = [verifyToken, authorizedRoles('Owner', 'Manager'), storeAccess()];

// Scratch-off games
router.get('/:storeId/games', member, C.getGames);
router.post('/:storeId/games', member, C.addGame);
router.put('/:storeId/games/:id', member, C.editGame);
router.delete('/:storeId/games/:id', manager, C.deleteGame);

// Packs (books)
router.get('/:storeId/packs', member, C.getPacks);
router.post('/:storeId/packs', member, C.addPack);
router.put('/:storeId/packs/:id', member, C.editPack);
router.post('/:storeId/packs/:id/activate', member, C.activatePack);
router.post('/:storeId/packs/:id/status', member, C.closePack);
router.delete('/:storeId/packs/:id', manager, C.deletePack);

// Daily ticket counts (?date=YYYY-MM-DD&shift=Day)
router.get('/:storeId/counts', member, C.getCounts);
router.put('/:storeId/counts', member, C.saveCounts);

// Terminal report + POS totals for one day, and the monthly report (?month=YYYY-MM)
router.get('/:storeId/daily/:date', member, C.getDaily);
router.put('/:storeId/daily/:date', member, C.saveDaily);
router.put('/:storeId/daily/:date/pos', manager, C.savePosTotals);
router.get('/:storeId/monthly', manager, C.getMonthly);

module.exports = router;
