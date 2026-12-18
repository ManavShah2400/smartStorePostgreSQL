// AuthController.js
const pool = require('../db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const sendEmail = require('../utlis/sendEmail');

const signup = async (req, res) => {
    const client = await pool.connect();
    try {
        const { name, email, password, role, phone } = req.body;
        if (!name || !email || !password || !role) {
            return res.status(400).json({ message: "All fields are required", success: false });
        }

        // Check if user exists
        const { rows: existingUserRows } = await client.query("SELECT * FROM users WHERE LOWER(email)=LOWER($1)", [email]);
        if (existingUserRows.length > 0) {
            return res.status(409).json({ message: "User Already Exists", success: false });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        await client.query('BEGIN');

        // Insert user
        const { rows } = await client.query(
            "INSERT INTO users (name, email, password, role, phone) VALUES ($1,$2,$3,$4,$5) RETURNING *",
            [name, email, hashedPassword, role, phone]
        );
        const newUser = rows[0];

        // // Assign stores if provided
        // if (storeIds && storeIds.length > 0) {
        //     // Validate stores exist
        //     const { rows: validStores } = await client.query(
        //         "SELECT id FROM stores WHERE id = ANY($1::int[])", [storeIds]
        //     );
        //     if (validStores.length !== storeIds.length) {
        //         await client.query('ROLLBACK');
        //         return res.status(400).json({ message: "One or more storeIds are invalid" });
        //     }

        //     const insertPromises = storeIds.map(storeId =>
        //         client.query("INSERT INTO user_stores (user_id, store_id) VALUES ($1, $2)", [newUser.id, storeId])
        //     );
        //     await Promise.all(insertPromises);
        // }

        await client.query('COMMIT');

        const jwtToken = jwt.sign(
            { email: newUser.email, id: newUser.id, role: newUser.role },
            process.env.JWT_SECRET,
            { expiresIn: '24h' }
        );

        res.status(201).json({
            message: "Signup Successfully",
            success: true,
            jwtToken,
            email: newUser.email,
            name: newUser.name,
            userId: newUser.id,
            role: newUser.role
        });

    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    } finally {
        client.release();
    }
};

const login = async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) return res.status(400).json({ message: "All fields are required", success: false });

        const { rows } = await pool.query("SELECT * FROM users WHERE LOWER(email)=LOWER($1)", [email]);
        const user = rows[0];
        // Same answer for an unknown email and a wrong password, so nobody can probe which emails exist
        const wrong = () => res.status(401).json({ message: "Email or password is wrong", success: false });
        if (!user) return wrong();

        const isPasswordEqual = await bcrypt.compare(password, user.password);
        if (!isPasswordEqual) return wrong();

        // Fetch all stores assigned to the user
        const { rows: storeRows } = await pool.query(
            `SELECT s.id, s.business_name, us.role_in_store
             FROM stores s
             JOIN user_stores us ON s.id = us.store_id
             WHERE us.user_id=$1 AND us.status='active'`, [user.id]
        );
        const storeIds = storeRows.map(store => ({ id: store.id.toString(), name: store.business_name, role: store.role_in_store }));

        const jwtToken = jwt.sign(
            { email: user.email, id: user.id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '24h' }
        );

        res.status(200).json({
            message: "Login Success",
            success: true,
            jwtToken,
            email: user.email,
            name: user.name,
            userId: user.id,
            role: user.role,
            storeIds
        });

    } catch (err) {
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
};

const getUserDetails = async (req, res) => {
    try {
        const { id } = req.params;
        if (String(req.user.id) !== String(id)) {
            return res.status(403).json({ message: "Access denied", success: false });
        }
        const { rows } = await pool.query(
            "SELECT id, name, email, role, phone, created_at, updated_at FROM users WHERE id=$1", [id]);
        if (!rows[0]) return res.status(404).json({ message: "User not found", success: false });

        res.status(200).json({ message: "User fetched successfully", success: true, data: rows[0] });
    } catch (err) {
        res.status(500).json({ message: "Internal Server Error", success: false, error: err.message });
    }
};

// Forgot Password
const forgotPassword = async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        if (!email) return res.status(400).json({ message: "Email required", success: false });

        const { rows } = await pool.query("SELECT * FROM users WHERE LOWER(email)=LOWER($1)", [email]);
        const user = rows[0];
        // Same reply whether or not the email has an account, so the form can't be used to find accounts
        const sent = () => res.status(200).json({ message: "If an account exists for that email, a reset link is on its way.", success: true });
        if (!user) return sent();

        const token = crypto.randomBytes(32).toString("hex");
        const expiry = new Date(Date.now() + 3600000); // 1 hour

        await pool.query(
            "UPDATE users SET reset_token=$1, reset_token_expiry=$2 WHERE id=$3",
            [token, expiry, user.id]
        );

        // The reset page lives in the frontend. Never send the token back in the response.
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
        await sendEmail(email,
            "Password Reset Request", `Reset your password: ${frontendUrl}/reset-password?token=${token}`);

        sent();

    } catch (err) {
        if (err.code === 'EMAIL_FAILED') {
            return res.status(502).json({ message: "The reset email could not be sent. Please try again later.", success: false });
        }
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
};

// Reset Password
const resetPassword = async (req, res) => {
    try {
        const { token, newPassword } = req.body;
        if (!token || !newPassword) return res.status(400).json({ message: "Token and new password required", success: false });
        if (String(newPassword).length < 8) return res.status(400).json({ message: "Password must be at least 8 characters", success: false });

        const { rows } = await pool.query(
            "SELECT * FROM users WHERE reset_token=$1 AND reset_token_expiry > NOW()",
            [token]
        );
        const user = rows[0];
        if (!user) return res.status(400).json({ message: "Invalid or expired token", success: false });

        const hashedPassword = await bcrypt.hash(newPassword, 10);

        await pool.query(
            "UPDATE users SET password=$1, reset_token=NULL, reset_token_expiry=NULL WHERE id=$2",
            [hashedPassword, user.id]
        );

        res.status(200).json({ message: "Password reset successfully", success: true });

    } catch (err) {
        res.status(500).json({ message: "Internal Server Error", success: false, error: err.message });
    }
};

module.exports = {
    signup,
    login,
    getUserDetails,
    forgotPassword,
    resetPassword
};
