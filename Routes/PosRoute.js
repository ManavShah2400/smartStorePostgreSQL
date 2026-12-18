const express = require('express');
const router = express.Router();
const verifyToken = require('../Middlewares/uservalidation');
const storeAccess = require('../Middlewares/storeAccess');
const authorizedRoles = require('../Middlewares/roleMiddleware');
const Pos = require('../Controller/PosController');
const PriceQueue = require('../Controller/PriceQueueController');

// Store agent (authenticated with its X-Agent-Key, not a user login)
router.post('/ingest', Pos.agentAuth, Pos.ingest);
router.post('/heartbeat', Pos.agentAuth, Pos.heartbeat);
router.get('/agent/price-changes', Pos.agentAuth, PriceQueue.agentPull);
router.post('/agent/price-changes/result', Pos.agentAuth, PriceQueue.agentResult);

// Reports
const managers = [verifyToken, authorizedRoles('Owner', 'Manager'), storeAccess()];
router.get('/:storeId/live', ...managers, Pos.live);
router.get('/:storeId/daily', ...managers, Pos.daily);
router.get('/:storeId/monthly', ...managers, Pos.monthly);

// Price changes queued for the POS (from Scan Invoice)
router.get('/:storeId/price-changes', ...managers, PriceQueue.list);
router.delete('/:storeId/price-changes/:id', ...managers, PriceQueue.cancel);
router.post('/:storeId/price-changes/:id/retry', ...managers, PriceQueue.retry);

// Agent keys (owner only)
const owner = [verifyToken, authorizedRoles('Owner'), storeAccess()];
router.get('/:storeId/agents', ...owner, Pos.listAgents);
router.post('/:storeId/agents', ...owner, Pos.createAgent);
router.delete('/:storeId/agents/:id', ...owner, Pos.revokeAgent);

module.exports = router;
