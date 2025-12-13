const joi = require('joi');

const signupValidation = (req, res, next) => {
    const allowedRoles = ['Owner', 'Manager', 'Employee'];
    const schema = joi.object({
        name: joi.string().min(3).max(100).required(),
        email: joi.string().email().required(),
        phone: joi.string().pattern(/^[0-9]{10}$/).required(),
        password: joi.string().min(4).max(100).required(),
        role: joi.string().valid(...allowedRoles).required()
    });
    const { error } = schema.validate(req.body);
    if (error) {
        console.error('Validation error details:', error);
        const messages = error.details.map(d => d.message);
        return res.status(400).json({ 
            message: "Bad request",
            success: false,
            errors: messages
        });
    }
    next();
}

const loginValidation = (req, res, next) => {
    const schema = joi.object({
        email: joi.string().email().required(),
        password: joi.string().min(4).max(100).required(),
    });
    const { error } = schema.validate(req.body);
    if (error) {
        const messages = error.details.map(d => d.message);
        return res.status(400).json({ 
            message: "Bad request",
            success: false,
            errors: messages
        });
    }
    next();
}

module.exports = {
    signupValidation,
    loginValidation
}