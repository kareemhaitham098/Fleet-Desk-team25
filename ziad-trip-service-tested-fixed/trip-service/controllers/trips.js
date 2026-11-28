const trips = require('../services/tripService');
const { badRequest } = require('../utils/errors');
const { securityLog } = require('../middleware/logger');

async function list(req,res) {
  const status=req.query.status;
  res.status(200).json(await trips.listTrips(req.user,{status}));
}
async function create(req,res) {
  const trip=await trips.createTrip(req.body,req.user,req.get('Authorization'));
  securityLog(req,'trip_created',201,{tripId:trip.id});
  res.status(201).json(trip);
}
async function get(req,res) { res.status(200).json(await trips.getTrip(req.params.id,req.user)); }
async function cancel(req,res) { const trip=await trips.cancelTrip(req.params.id,req.user); securityLog(req,'trip_cancelled',200,{tripId:trip.id}); res.status(200).json(trip); }
async function checkIn(req,res) {
  if (req.body.mileage === undefined) throw badRequest('mileage is required and must be a whole number.');
  const result=await trips.checkIn(req.params.id,req.body.mileage,req.user,req.get('Authorization'));
  securityLog(req,'trip_checked_in',200,{tripId:req.params.id,vehicleId:result.trip.vehicle_id});
  res.status(200).json(result);
}
async function checkOut(req,res) {
  if (req.body.mileage === undefined) throw badRequest('mileage is required and must be a whole number.');
  const trip=await trips.checkOut(req.params.id,req.body,req.user,req.get('Authorization'));
  securityLog(req,'trip_checked_out',200,{tripId:trip.id});
  res.status(200).json(trip);
}
async function listFuel(req,res) {
  res.status(200).json(await trips.listFuelLogs(req.user,{vehicleId:req.query.vehicleId}));
}
async function createFuel(req,res) {
  const log=await trips.createFuelLog(req.body,req.user,req.get('Authorization'));
  securityLog(req,'fuel_log_created',201,{fuelLogId:log.id});
  res.status(201).json(log);
}
async function reportSummary(req,res) { res.status(200).json(await trips.summary(req.user)); }
module.exports={list,create,get,cancel,checkIn,checkOut,listFuel,createFuel,reportSummary};
