const pool = require('../db');

// Only lets a user through if they are an active member of the store they ask for.
// Use after verifyToken. By default the store id comes from the :storeId URL param.
const storeAccess = (getStoreId = (req) => req.params.storeId) => async (req, res, next) => {
    const storeId = Number(getStoreId(req));
    if (!Number.isInteger(storeId) || storeId <= 0) {
        return res.status(400).json({ message: "Invalid Store Id", success: false });
    }
    try {
        const { rowCount } = await pool.query(
            `SELECT 1 FROM user_stores WHERE user_id = $1 AND store_id = $2 AND status = 'active'`,
            [req.user.id, storeId]
        );
        if (rowCount === 0) {
            return res.status(403).json({ message: "You do not have access to this store", success: false });
        }
        next();
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

module.exports = storeAccess;
