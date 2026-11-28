const { db } = require('../db/sql');
const { badRequest, notFound, forbidden, conflict } = require('../utils/errors');

function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function requiredText(value, field, min=1, max=200) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw badRequest(`${field} must be between ${min} and ${max} characters.`);
  return value.trim();
}
function optionalDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest(`${field} must be an ISO date.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw badRequest(`${field} must be a valid date.`);
  return date;
}
function number(value, field, min, max, integer=false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw badRequest(`${field} must be a ${integer ? 'whole number' : 'number'} between ${min} and ${max}.`);
  }
  return value;
}
function assertVehicleId(id) {
  if (!isUuid(id)) throw badRequest('vehicleId must be a valid UUID.');
}
function assertTripId(id) {
  if (!isUuid(id)) throw notFound('Trip');
  return id;
}
function canSee(trip,user) {
  if (user.role !== 'FleetAdmin' && trip.user_id !== user.id) throw forbidden('You can only access your own trips.');
}
async function listTrips(user, {status}={}) {
  if (status && !['Planned','InProgress','Completed','Cancelled'].includes(status)) throw badRequest('Invalid trip status.');
  if (user.role === 'FleetAdmin') {
    return status ? db`SELECT * FROM trips WHERE status=${status} ORDER BY created_at DESC`
      : db`SELECT * FROM trips ORDER BY created_at DESC`;
  }
  return status ? db`SELECT * FROM trips WHERE user_id=${user.id} AND status=${status} ORDER BY created_at DESC`
    : db`SELECT * FROM trips WHERE user_id=${user.id} ORDER BY created_at DESC`;
}
async function bookingRequest(bookingId, authorization) {
  const base=(process.env.BOOKING_API_URL || 'http://localhost:3002').replace(/\/$/,'');
  let response;
  try { response=await fetch(`${base}/api/bookings/${encodeURIComponent(bookingId)}`,{headers:{Accept:'application/json',Authorization:authorization || ''}}); }
  catch { throw new (require('../utils/errors').HttpError)(503,'BOOKING_API_UNAVAILABLE','Could not reach the Booking API.'); }
  const data=await response.json().catch(()=>({}));
  if (!response.ok) {
    if (response.status===404) throw notFound('Booking');
    throw new (require('../utils/errors').HttpError)(response.status===401?401:response.status===403?403:response.status===409?409:503,data?.error?.code||'BOOKING_API_ERROR',data?.error?.message||'Booking API could not verify this booking.');
  }
  return data.booking || data.data || data;
}
function firstDefined(object, keys) { for (const key of keys) if (object?.[key] !== undefined && object?.[key] !== null) return object[key]; return null; }
async function createTrip(body,user,authorization) {
  if (!body.bookingId || !isUuid(body.bookingId)) throw badRequest('A valid approved bookingId is required. Trips must be created from bookings.');
  const booking=await bookingRequest(body.bookingId,authorization);
  const status=String(firstDefined(booking,['status','bookingStatus']) || '').toLowerCase();
  if (status!=='approved') throw conflict('BOOKING_NOT_APPROVED','A trip can only be created from an Approved booking.');
  const owner=firstDefined(booking,['userId','user_id','customerId','customer_id','createdBy','created_by']);
  if (!owner || String(owner)!==String(user.id)) throw forbidden('You can only create trips from your own bookings.');
  const vehicleId=firstDefined(booking,['vehicleId','vehicle_id','carId','car_id']);
  if (!vehicleId || !isUuid(String(vehicleId))) throw badRequest('The approved booking does not contain a valid vehicle ID.');
  const startValue=firstDefined(booking,['plannedStartAt','planned_start_at','startDate','start_date','startAt','start_at']);
  const endValue=firstDefined(booking,['plannedEndAt','planned_end_at','endDate','end_date','endAt','end_at']);
  const estimate=firstDefined(booking,['estimatedKm','estimated_km','estimatedDistanceKm','estimated_distance_km','estimatedMileage','estimated_mileage']);
  // The estimate is optional: it can be missing when the route service (OpenRouteService) is down or not configured.
  if (estimate!==null && (!Number.isFinite(Number(estimate)) || Number(estimate)<0)) throw badRequest('The booking has an invalid estimated kilometre value.');
  const estimatedKm=estimate===null ? null : Number(estimate);
  const purpose=requiredText(String(firstDefined(booking,['purpose','reason','title']) || body.purpose || 'Business trip'),'purpose',3,200);
  const destination=requiredText(String(firstDefined(booking,['destination','destinationAddress','destination_address','location']) || body.destination || 'Booking destination'),'destination',2,200);
  const start=optionalDate(startValue,'booking start date');
  const end=optionalDate(endValue,'booking end date');
  if (start && end && end<=start) throw badRequest('Booking end date must be after its start date.');
  const notes=body.notes===undefined || body.notes===null ? null : requiredText(body.notes,'notes',1,1000);
  const rows=await db`INSERT INTO trips (user_id,user_name,booking_id,vehicle_id,purpose,destination,planned_start_at,planned_end_at,estimated_km,notes)
    VALUES (${user.id},${user.name},${body.bookingId},${vehicleId},${purpose},${destination},${start},${end},${estimatedKm},${notes}) RETURNING *`;
  return rows[0];
}
async function getTrip(id,user) {
  assertTripId(id);
  const rows=await db`SELECT * FROM trips WHERE id=${id}`;
  if (!rows.length) throw notFound('Trip');
  canSee(rows[0],user);
  return rows[0];
}
async function checkIn(id,mileage,user,authorization) {
  assertTripId(id);
  if (user.role !== 'FleetAdmin') throw forbidden('Only a Fleet Admin can check in a trip and update vehicle mileage.');
  const m=number(mileage,'mileage',0,2000000,true);
  const rows=await db`SELECT * FROM trips WHERE id=${id}`;
  if (!rows.length) throw notFound('Trip');
  const trip=rows[0];
  if (trip.status !== 'Planned') throw conflict('TRIP_NOT_PLANNED','Only a planned trip can be checked in.');
  const fleetBase=(process.env.FLEET_API_URL || 'http://localhost:3001').replace(/\/$/,'');
  let response;
  try {
    response=await fetch(`${fleetBase}/api/vehicles/${trip.vehicle_id}/mileage`, {
      method:'PATCH',
      headers:{'Content-Type':'application/json','Accept':'application/json','Authorization':authorization || ''},
      body:JSON.stringify({mileage:m})
    });
  } catch (e) {
    throw new (require('../utils/errors').HttpError)(503,'FLEET_API_UNAVAILABLE','Could not reach the Fleet API. The trip was not checked in.');
  }
  const data=await response.json().catch(()=>({}));
  if (!response.ok) {
    const status=[400,401,403,404,409].includes(response.status) ? response.status : 503;
    const code=data?.error?.code || 'FLEET_API_ERROR';
    const message=data?.error?.message || 'Fleet API rejected the mileage update.';
    throw new (require('../utils/errors').HttpError)(status,code,message);
  }
  const updated=await db`UPDATE trips SET status='InProgress',check_in_mileage=${m},checked_in_at=now(),updated_at=now()
    WHERE id=${id} AND status='Planned' RETURNING *`;
  if (!updated.length) throw conflict('TRIP_STATE_CHANGED','Trip status changed before check-in could be saved.');
  return {trip:updated[0],vehicle:data};
}
async function checkOut(id,body,user,authorization) {
  assertTripId(id);
  if (user.role !== 'FleetAdmin') throw forbidden('Only a Fleet Admin can check out a trip.');
  const mileage=number(body.mileage,'mileage',0,2000000,true);
  const rows=await db`SELECT * FROM trips WHERE id=${id}`;
  if (!rows.length) throw notFound('Trip');
  const trip=rows[0];
  if (trip.status !== 'InProgress') throw conflict('TRIP_NOT_IN_PROGRESS','Only an active trip can be checked out.');
  if (trip.check_in_mileage !== null && mileage < Number(trip.check_in_mileage)) throw badRequest('Checkout mileage cannot be lower than check-in mileage.');
  const fleetBase=(process.env.FLEET_API_URL || 'http://localhost:3001').replace(/\/$/,'');
  let fleetResponse;
  try { fleetResponse=await fetch(`${fleetBase}/api/vehicles/${trip.vehicle_id}/mileage`,{method:'PATCH',headers:{'Content-Type':'application/json','Accept':'application/json','Authorization':authorization || ''},body:JSON.stringify({mileage})}); }
  catch { throw new (require('../utils/errors').HttpError)(503,'FLEET_API_UNAVAILABLE','Could not reach Fleet API. Checkout was not completed.'); }
  const fleetData=await fleetResponse.json().catch(()=>({}));
  if (!fleetResponse.ok) throw new (require('../utils/errors').HttpError)([400,401,403,404,409].includes(fleetResponse.status)?fleetResponse.status:503,fleetData?.error?.code||'FLEET_API_ERROR',fleetData?.error?.message||'Fleet API rejected the checkout mileage.');
  const actualKm=Math.max(0,mileage-Number(trip.check_in_mileage || 0));
  // Complete the booking first: if Booking refuses (for example the booking has not started yet),
  // the trip stays InProgress instead of becoming Completed while its booking stays Approved.
  if (trip.booking_id) {
    const bookingBase=(process.env.BOOKING_API_URL || 'http://localhost:3002').replace(/\/$/,'');
    let bookingResponse;
    try { bookingResponse=await fetch(`${bookingBase}/api/bookings/${trip.booking_id}/status`,{method:'PATCH',headers:{'Content-Type':'application/json','Accept':'application/json','Authorization':authorization || ''},body:JSON.stringify({status:'Completed',actualKm})}); }
    catch { throw new (require('../utils/errors').HttpError)(503,'BOOKING_API_UNAVAILABLE','Booking API could not be reached. The trip was not checked out.'); }
    if (!bookingResponse.ok) {
      const bookingData=await bookingResponse.json().catch(()=>({}));
      const status=[400,401,403,404,409].includes(bookingResponse.status) ? bookingResponse.status : 503;
      throw new (require('../utils/errors').HttpError)(status,bookingData?.error?.code||'BOOKING_COMPLETION_FAILED',
        `${bookingData?.error?.message||'The booking could not be completed.'} The trip was not checked out.`);
    }
  }
  const updated=await db`UPDATE trips SET status='Completed',check_out_mileage=${mileage},actual_km=${actualKm},checked_out_at=now(),updated_at=now()
    WHERE id=${id} AND status='InProgress' RETURNING *`;
  if (!updated.length) throw conflict('TRIP_STATE_CHANGED','Trip status changed before checkout could be saved.');
  return updated[0];
}
async function cancelTrip(id,user) {
  assertTripId(id);
  const rows=await db`SELECT * FROM trips WHERE id=${id}`;
  if (!rows.length) throw notFound('Trip');
  canSee(rows[0],user);
  if (!['Planned'].includes(rows[0].status)) throw conflict('TRIP_CANNOT_CANCEL','Only planned trips can be cancelled.');
  const updated=await db`UPDATE trips SET status='Cancelled',updated_at=now() WHERE id=${id} AND status='Planned' RETURNING *`;
  if (!updated.length) throw conflict('TRIP_STATE_CHANGED','Trip status changed before cancellation.');
  return updated[0];
}
async function fleetVehicle(vehicleId,authorization) {
  const base=(process.env.FLEET_API_URL || 'http://localhost:3001').replace(/\/$/,'');
  let response;
  try { response=await fetch(`${base}/api/vehicles/${vehicleId}`,{headers:{Accept:'application/json',Authorization:authorization || ''}}); }
  catch { throw new (require('../utils/errors').HttpError)(503,'FLEET_API_UNAVAILABLE','Could not verify vehicle with Fleet API.'); }
  if (response.status===404) throw notFound('Fleet vehicle');
  if (!response.ok) throw new (require('../utils/errors').HttpError)(503,'FLEET_API_ERROR','Could not verify vehicle with Fleet API.');
  const data=await response.json().catch(()=>({})); return data.vehicle || data.data || data;
}
async function listFuelLogs(user,{vehicleId}={}) {
  if (vehicleId !== undefined) assertVehicleId(vehicleId);
  if (user.role === 'FleetAdmin') return vehicleId
    ? db`SELECT * FROM fuel_logs WHERE vehicle_id=${vehicleId} ORDER BY fuelled_at DESC`
    : db`SELECT * FROM fuel_logs ORDER BY fuelled_at DESC`;
  return vehicleId
    ? db`SELECT * FROM fuel_logs WHERE user_id=${user.id} AND vehicle_id=${vehicleId} ORDER BY fuelled_at DESC`
    : db`SELECT * FROM fuel_logs WHERE user_id=${user.id} ORDER BY fuelled_at DESC`;
}
async function createFuelLog(body,user,authorization) {
  assertVehicleId(body.vehicleId);
  const litres=number(body.litres,'litres',0.01,2000);
  const cost=number(body.cost,'cost',0,1000000);
  const mileage=number(body.mileage,'mileage',0,2000000,true);
  const isAdmin=user.role==='FleetAdmin';
  let tripId=body.tripId || null;
  if (tripId && !isUuid(tripId)) throw badRequest('tripId must be a valid UUID.');
  // Employees can only log fuel against one of their own trips. Admins can log for any car.
  if (!isAdmin && !tripId) throw forbidden('Employees must link a fuel log to one of their own trips (tripId is required).');
  const vehicle=await fleetVehicle(body.vehicleId,authorization);
  const currentMileage=firstDefined(vehicle,['currentMileage','current_mileage','mileage']);
  if (currentMileage!==null && Number.isFinite(Number(currentMileage)) && mileage<Number(currentMileage)) throw badRequest(`Fuel log mileage cannot be lower than the vehicle's current mileage (${Number(currentMileage)} km).`);
  if (tripId) {
    const rows=await db`SELECT id,user_id,vehicle_id,status,check_in_mileage FROM trips WHERE id=${tripId}`;
    if (!rows.length) throw notFound('Trip');
    if (!isAdmin && String(rows[0].user_id)!==String(user.id)) throw forbidden('You can only attach fuel logs to your own trips.');
    if (!isAdmin && rows[0].status==='Cancelled') throw conflict('TRIP_CANCELLED','You cannot add fuel logs to a cancelled trip.');
    if (String(rows[0].vehicle_id)!==String(body.vehicleId)) throw badRequest('Fuel log vehicle must match the linked trip vehicle.');
    if (rows[0].check_in_mileage!==null && mileage<Number(rows[0].check_in_mileage)) throw badRequest('Fuel log mileage cannot be lower than the trip check-in mileage.');
  }
  const station=body.station === undefined || body.station === null || body.station === '' ? null : requiredText(body.station,'station',1,120);
  const notes=body.notes === undefined || body.notes === null || body.notes === '' ? null : requiredText(body.notes,'notes',1,1000);
  const fuelledAt=optionalDate(body.fuelledAt,'fuelledAt') || new Date();
  const rows=await db`INSERT INTO fuel_logs (user_id,user_name,vehicle_id,trip_id,litres,cost,mileage,fuelled_at,station,notes)
    VALUES (${user.id},${user.name},${body.vehicleId},${tripId},${litres},${cost},${mileage},${fuelledAt},${station},${notes}) RETURNING *`;
  return rows[0];
}
async function summary(user) {
  const isAdmin=user.role==='FleetAdmin';
  const [trips,fuel,vehicleReports]=await Promise.all([
    isAdmin ? db`SELECT status,count(*)::int AS count FROM trips GROUP BY status` : db`SELECT status,count(*)::int AS count FROM trips WHERE user_id=${user.id} GROUP BY status`,
    isAdmin ? db`SELECT count(*)::int AS entries,COALESCE(sum(litres),0)::float AS litres,COALESCE(sum(cost),0)::float AS cost FROM fuel_logs` : db`SELECT count(*)::int AS entries,COALESCE(sum(litres),0)::float AS litres,COALESCE(sum(cost),0)::float AS cost FROM fuel_logs WHERE user_id=${user.id}`,
    isAdmin ? db`SELECT t.vehicle_id,COALESCE(t.km_driven,0)::float AS km_driven,COALESCE(f.fuel_cost,0)::float AS fuel_cost,CASE WHEN COALESCE(t.km_driven,0)>0 THEN (COALESCE(f.fuel_cost,0)/t.km_driven)::float ELSE 0 END AS fuel_cost_per_km,CASE WHEN COALESCE(t.km_driven,0)>0 THEN (COALESCE(f.litres,0)*100/t.km_driven)::float ELSE 0 END AS litres_per_100km,COALESCE(t.estimate_exceeded,false) AS estimate_exceeded FROM (SELECT vehicle_id,sum(actual_km) AS km_driven,bool_or(estimated_km>0 AND actual_km>estimated_km*1.25) AS estimate_exceeded FROM trips WHERE status='Completed' GROUP BY vehicle_id) t LEFT JOIN (SELECT vehicle_id,sum(cost) AS fuel_cost,sum(litres) AS litres FROM fuel_logs GROUP BY vehicle_id) f ON f.vehicle_id=t.vehicle_id` : db`SELECT t.vehicle_id,COALESCE(t.km_driven,0)::float AS km_driven,COALESCE(f.fuel_cost,0)::float AS fuel_cost,CASE WHEN COALESCE(t.km_driven,0)>0 THEN (COALESCE(f.fuel_cost,0)/t.km_driven)::float ELSE 0 END AS fuel_cost_per_km,CASE WHEN COALESCE(t.km_driven,0)>0 THEN (COALESCE(f.litres,0)*100/t.km_driven)::float ELSE 0 END AS litres_per_100km,COALESCE(t.estimate_exceeded,false) AS estimate_exceeded FROM (SELECT vehicle_id,sum(actual_km) AS km_driven,bool_or(estimated_km>0 AND actual_km>estimated_km*1.25) AS estimate_exceeded FROM trips WHERE status='Completed' AND user_id=${user.id} GROUP BY vehicle_id) t LEFT JOIN (SELECT vehicle_id,sum(cost) AS fuel_cost,sum(litres) AS litres FROM fuel_logs WHERE user_id=${user.id} GROUP BY vehicle_id) f ON f.vehicle_id=t.vehicle_id`
  ]);
  return {trips,fuel:fuel[0],vehicleReports};
}
module.exports={listTrips,createTrip,getTrip,checkIn,checkOut,cancelTrip,listFuelLogs,createFuelLog,summary,isUuid};
