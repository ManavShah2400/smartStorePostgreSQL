const pool = require('../db');

// The store a request is about: URL param first, then body or query.
const requestStoreId = (req) =>
    req.params?.storeId ?? req.body?.storeId ?? req.body?.store_id ?? req.query?.storeId;

// Lets a request through only if the user has one of the allowed roles.
// When the request names a store, the role is the user's role IN THAT STORE
// (user_stores.role_in_store), not the role on their account. Otherwise someone
// who signed up as an Owner and was added to your store as an Employee would get
// owner rights in your store.
const authorizedRoles = (...allowedRoles) => {
    return async (req, res, next) => {
        const storeId = Number(requestStoreId(req));
        if (!Number.isInteger(storeId) || storeId <= 0) {
            // No store in the request (e.g. creating a store): use the account role
            if (!allowedRoles.includes(req.user.role)) {
                return res.status(403).json({ message: "Access denied", success: false });
            }
            return next();
        }
        try {
            const { rows } = await pool.query(
                `SELECT role_in_store FROM user_stores
                 WHERE user_id = $1 AND store_id = $2 AND status = 'active'`,
                [req.user.id, storeId]
            );
            const storeRole = rows[0]?.role_in_store;
            if (!storeRole) {
                return res.status(403).json({ message: "You do not have access to this store", success: false });
            }
            if (!allowedRoles.includes(storeRole)) {
                return res.status(403).json({ message: "Access denied", success: false });
            }
            req.storeRole = storeRole;
            next();
        } catch (err) {
            console.log("Error:", err.message);
            res.status(500).json({ message: "Internal server error", success: false });
        }
    };
};

module.exports = authorizedRoles;
