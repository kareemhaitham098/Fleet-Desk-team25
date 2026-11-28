// BOOKING_API_URL comes from js/config.js (declaring it again here stops this script from loading).
const user = requireLogin();
const isAdmin = Session.isAdmin();
let vehicles = [];
let trips = [];
let pendingMileageAction = null;

function dateText(value) {
  return value ? formatDate(value) : '—';
}
function moneyText(value) {
  return Number(value || 0).toLocaleString('en-GB', {minimumFractionDigits:2, maximumFractionDigits:2});
}
function fillVehicleOptions() {
  const options = vehicles.map(v => ({id:v.id,label:`${v.plateNumber} — ${v.make} ${v.model}`}));
  const fuelSelect = document.getElementById('fuel-vehicle');
  [fuelSelect].forEach(select => {
    select.replaceChildren(el('option','Choose a car'));
    select.options[0].value = '';
    options.forEach(item => {
      const option = el('option',item.label);
      option.value = item.id;
      select.append(option);
    });
  });
}
async function loadVehicles() {
  vehicles = await api('/api/vehicles', {base:FLEET_API_URL});
  fillVehicleOptions();
}
function plateFor(id) { const v=vehicles.find(item=>String(item.id)===String(id)); return v?.plateNumber || v?.plate_number || 'Unknown plate'; }
async function loadApprovedBookings() {
  const data=await api('/api/bookings',{base:BOOKING_API_URL});
  const bookings=Array.isArray(data)?data:(data.bookings||data.data||[]);
  const select=document.getElementById('bookingId');
  select.replaceChildren(el('option','Choose one of your approved bookings')); select.options[0].value='';
  bookings.filter(b=>String(b.status||b.bookingStatus).toLowerCase()==='approved').forEach(b=>{
    const option=el('option',`${b.bookingNumber||b.reference||b.id} — ${b.destination||b.location||'Approved booking'} · ${b.estimatedKm??b.estimated_km??'?'} km`); option.value=b.id; select.append(option);
  });
}
async function loadSummary() {
  const data = await api('/api/trips/reports/summary', {base:TRIPS_API_URL});
  const fuel = data.fuel || {};
  document.getElementById('summary').textContent =
    `${fuel.entries || 0} fuel entries · ${Number(fuel.litres || 0).toLocaleString()} litres · ${moneyText(fuel.cost)} total fuel cost`;
  const reportRows=document.getElementById('report-rows'); reportRows.replaceChildren();
  (data.vehicleReports||[]).forEach(item=>{const row=el('tr'); row.append(el('td',plateFor(item.vehicle_id)),el('td',Number(item.km_driven||0).toLocaleString()),el('td',moneyText(item.fuel_cost_per_km)),el('td',Number(item.litres_per_100km||0).toFixed(2)),el('td',item.estimate_exceeded?'Actual km > estimate by 25%':'—'));reportRows.append(row);});
  const target = document.getElementById('status-summary');
  target.replaceChildren();
  (data.trips || []).forEach(item => target.append(el('p',`${item.status}: ${item.count}`)));
}
async function loadTrips() {
  const status = document.getElementById('trip-status').value;
  const params = new URLSearchParams();
  if (status) params.set('status',status);
  trips = await api(`/api/trips?${params.toString()}`,{base:TRIPS_API_URL});
  const body = document.getElementById('trip-rows');
  body.replaceChildren();
  document.getElementById('trip-empty').hidden = trips.length > 0;
  const tripSelect = document.getElementById('fuel-trip');
  tripSelect.replaceChildren(el('option','No linked trip'));
  tripSelect.options[0].value = '';
  trips.forEach(trip => {
    const row=el('tr');
    const diff=trip.actual_km!=null && Number(trip.estimated_km)>0 ? ((Number(trip.actual_km)-Number(trip.estimated_km))/Number(trip.estimated_km)*100) : null;
    row.append(el('td',plateFor(trip.vehicle_id)),el('td',`${trip.purpose} → ${trip.destination}`),
      el('td',trip.status,`badge ${trip.status.toLowerCase()}`),el('td',trip.estimated_km==null?'—':Number(trip.estimated_km).toLocaleString()),
      el('td',trip.actual_km==null?'—':Number(trip.actual_km).toLocaleString()),el('td',diff===null?'—':`${diff>=0?'+':''}${diff.toFixed(1)}%`),
      el('td',trip.check_in_mileage == null ? '—' : Number(trip.check_in_mileage).toLocaleString()),
      el('td',`${dateText(trip.checked_in_at || trip.planned_start_at)}${trip.checked_out_at ? ` – ${dateText(trip.checked_out_at)}` : ''}`));
    const actions=el('td',null,'actions');
    if (trip.status === 'Planned' && isAdmin) {
      const checkIn=el('button','Check in','small');
      checkIn.addEventListener('click',()=>checkInTrip(trip));
      actions.append(checkIn);
    }
    if (trip.status === 'InProgress' && isAdmin) {
      const checkOut=el('button','Check out','small secondary'); checkOut.addEventListener('click',()=>checkOutTrip(trip)); actions.append(checkOut);
    }
    if (trip.status === 'Planned') { const cancel=el('button','Cancel','small secondary'); cancel.addEventListener('click',()=>cancelTrip(trip)); actions.append(cancel); }
    row.append(actions);
    body.append(row);
    const option=el('option',`${trip.purpose} — ${trip.destination}`);
    option.value=trip.id;
    tripSelect.append(option);
  });
}
async function loadFuel() {
  const logs=await api('/api/trips/fuel-logs',{base:TRIPS_API_URL});
  const body=document.getElementById('fuel-rows');
  body.replaceChildren();
  document.getElementById('fuel-empty').hidden=logs.length>0;
  logs.forEach(log=>{
    const row=el('tr');
    row.append(el('td',dateText(log.fuelled_at)),el('td',plateFor(log.vehicle_id)),el('td',Number(log.litres).toLocaleString()),
      el('td',moneyText(log.cost)),el('td',Number(log.mileage).toLocaleString()),el('td',log.station || '—'));
    body.append(row);
  });
}
async function createTrip(event) {
  event.preventDefault();
  const bookingId=document.getElementById('bookingId').value;
  if (!bookingId) { showMessage('page-message','Choose an approved booking first.'); return; }
  const body={bookingId,notes:document.getElementById('tripNotes').value.trim() || undefined};
  try { await api('/api/trips',{method:'POST',body,base:TRIPS_API_URL}); document.getElementById('trip-form').reset(); showMessage('page-message','Trip created from the approved booking.','success'); await Promise.all([loadTrips(),loadSummary()]); }
  catch(error) { showMessage('page-message',error.message); }
}

function askMileage(title, action) {
  pendingMileageAction=action; document.getElementById('mileage-title').textContent=title;
  document.getElementById('mileage-value').value=''; document.getElementById('mileage-dialog').showModal();
}
async function checkInTrip(trip) { askMileage('Check-in odometer mileage', async mileage=>{
  await api(`/api/trips/${trip.id}/check-in`,{method:'PATCH',body:{mileage},base:TRIPS_API_URL});
  showMessage('page-message','Trip checked in and vehicle mileage updated.','success'); await Promise.all([loadTrips(),loadSummary()]);
}); }
async function checkOutTrip(trip) { askMileage('Check-out odometer mileage', async mileage=>{
  await api(`/api/trips/${trip.id}/check-out`,{method:'PATCH',body:{mileage},base:TRIPS_API_URL});
  showMessage('page-message','Trip checked out, vehicle mileage updated and booking completed.','success'); await Promise.all([loadTrips(),loadSummary()]);
}); }
async function cancelTrip(trip) {
  if (!confirm('Cancel this planned trip?')) return;
  try { await api(`/api/trips/${trip.id}/cancel`,{method:'PATCH',body:{},base:TRIPS_API_URL}); showMessage('page-message','Trip cancelled.','success'); await Promise.all([loadTrips(),loadSummary()]); }
  catch(error) { showMessage('page-message',error.message); }
}

async function createFuelLog(event) {
  event.preventDefault();
  const vehicleId=document.getElementById('fuel-vehicle').value;
  const litres=Number(document.getElementById('litres').value);
  const cost=Number(document.getElementById('cost').value);
  const mileage=Number(document.getElementById('fuel-mileage').value);
  if (!vehicleId || !Number.isFinite(litres) || litres<=0 || !Number.isFinite(cost) || cost<0 || !Number.isInteger(mileage) || mileage<0) {
    showMessage('page-message','Enter a vehicle, valid litres, cost and whole-number mileage.');
    return;
  }
  const body={vehicleId,litres,cost,mileage};
  const tripId=document.getElementById('fuel-trip').value;
  const station=document.getElementById('station').value.trim();
  const notes=document.getElementById('fuelNotes').value.trim();
  const fuelledAt=toIso(document.getElementById('fuelledAt').value);
  if (tripId) body.tripId=tripId;
  if (station) body.station=station;
  if (notes) body.notes=notes;
  if (fuelledAt) body.fuelledAt=fuelledAt;
  try {
    await api('/api/trips/fuel-logs',{method:'POST',body,base:TRIPS_API_URL});
    document.getElementById('fuel-form').reset();
    showMessage('page-message','Fuel log saved.','success');
    await Promise.all([loadFuel(),loadSummary()]);
  } catch(error) { showMessage('page-message',error.message); }
}
if (user) {
  document.getElementById('trip-form').addEventListener('submit',createTrip);
  document.getElementById('mileage-cancel').addEventListener('click',()=>document.getElementById('mileage-dialog').close());
  document.getElementById('mileage-form').addEventListener('submit',async event=>{event.preventDefault();const value=document.getElementById('mileage-value').value;if(!/^\d+$/.test(value)){showMessage('page-message','Mileage must be a whole number.');return;}const action=pendingMileageAction;document.getElementById('mileage-dialog').close();try{if(action)await action(Number(value));}catch(error){showMessage('page-message',error.message);}});
  document.getElementById('fuel-form').addEventListener('submit',createFuelLog);
  document.getElementById('trip-status').addEventListener('change',()=>loadTrips().catch(e=>showMessage('page-message',e.message)));
  Promise.all([loadVehicles(),loadApprovedBookings(),loadTrips(),loadFuel(),loadSummary()])
    .catch(error=>showMessage('page-message',error.message));
}
