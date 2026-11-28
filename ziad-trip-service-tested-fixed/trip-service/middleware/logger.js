const crypto = require('crypto');
function requestLogger(req, res, next) {
  req.requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  const start = Date.now();
  res.on('finish', () => console.log(JSON.stringify({
    time: new Date().toISOString(), type: 'request', requestId: req.requestId,
    method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode,
    durationMs: Date.now() - start
  })));
  next();
}
function securityLog(req, event, status, details={}) {
  console.warn(JSON.stringify({time:new Date().toISOString(), type:'security', requestId:req.requestId,
    event, status, userId:req.user?.id, ...details}));
}
module.exports = { requestLogger, securityLog };
