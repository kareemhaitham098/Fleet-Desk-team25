const { HttpError } = require('../utils/errors');
function notFoundRoute(req,res) {
  res.status(404).json({error:{code:'ROUTE_NOT_FOUND',message:`No route for ${req.method} ${req.path}`}});
}
function errorHandler(err,req,res,next) {
  if (err.type === 'entity.parse.failed') return res.status(400).json({error:{code:'INVALID_JSON',message:'The request body is not valid JSON.'}});
  if (err.type === 'entity.too.large') return res.status(413).json({error:{code:'BODY_TOO_LARGE',message:'The request body is too large.'}});
  if (err instanceof HttpError) {
    const body={error:{code:err.code,message:err.message}};
    if (err.details) body.error.details=err.details;
    return res.status(err.status).json(body);
  }
  const databaseConflict = typeof err.code === 'string' && (err.code.startsWith('23') || ['40001', '40P01', '22001', '22003'].includes(err.code));
  if (databaseConflict) return res.status(409).json({error:{code:'DATABASE_CONFLICT',message:'The requested change conflicts with existing data, a database constraint, or another operation.'}});
  console.error(JSON.stringify({time:new Date().toISOString(),type:'error',requestId:req.requestId,path:req.originalUrl.split('?')[0],message:err.message}));
  return res.status(500).json({error:{code:'INTERNAL_ERROR',message:'Something went wrong. Please try again later.'}});
}
module.exports={notFoundRoute,errorHandler};
