const rateLimit = require('express-rate-limit');
const apiLimiter = rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:'draft-7',legacyHeaders:false,
  message:{error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}}});
module.exports={apiLimiter};
