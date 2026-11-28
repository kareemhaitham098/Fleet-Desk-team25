const { badRequest } = require('../utils/errors');
module.exports = function requireJson(req,res,next) {
  if (['POST','PUT','PATCH'].includes(req.method) && !req.is('application/json')) return next(badRequest('Content-Type must be application/json.'));
  next();
};
