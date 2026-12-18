const joi = require('joi');

const signupValidation = (req, res, next) => {
    const allowedRoles = ['Owner', 'Manager', 'Employee'];
    const schema = joi.object({
        name: joi.string().trim().min(2).max(100).required().label('Name'),
        email: joi.string().trim().email({ tlds: { allow: false } }).required().label('Email'),
        phone: joi.string().pattern(/^[0-9]{10}$/).required().label('Phone number')
            .messages({ 'string.pattern.base': 'Phone number must be exactly 10 digits' }),
        password: joi.string().min(8).max(100).required().label('Password'),
        role: joi.string().valid(...allowedRoles).required().label('Role')
    });
    const { error } = schema.validate(req.body, { errors: { wrap: { label: false } } });
    if (error) {
                const messages = error.details.map(d => d.message);
        return res.status(400).json({ 
            message: "Bad request",
            success: false,
            errors: messages
        });
    }
    req.body.email = req.body.email.trim().toLowerCase();
    next();
}

const loginValidation = (req, res, next) => {
    const schema = joi.object({
        email: joi.string().trim().email({ tlds: { allow: false } }).required().label('Email'),
        // No minimum here: accounts made before the 8-character rule must still be able to log in
        password: joi.string().max(100).required().label('Password'),
    });
    const { error } = schema.validate(req.body, { errors: { wrap: { label: false } } });
    if (error) {
        const messages = error.details.map(d => d.message);
        return res.status(400).json({ 
            message: "Bad request",
            success: false,
            errors: messages
        });
    }
    req.body.email = req.body.email.trim().toLowerCase();
    next();
}

module.exports = {
    signupValidation,
    loginValidation
}