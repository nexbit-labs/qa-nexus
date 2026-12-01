// Fixture: intentionally fake secret + unsafe code for security.static
const token = "ghp_aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fH3jL5";
const aws = "AKIAZ7VRSQ2BN5XQ4MPT";
module.exports = (req) => eval(req.query.code);
