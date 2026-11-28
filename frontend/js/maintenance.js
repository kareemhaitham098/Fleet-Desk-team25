// Maintenance page (Fleet Admin only; the server also enforces this).

const user = requireLogin({ adminOnly: true });

async function loadDue() {
  const cars = await api('/api/maintenance/due');
  const list = document.getElementById('due-list');
  list.replaceChildren();
  document.getElementById('due-empty').hidden = cars.length > 0;
  cars.forEach((car) => {
    list.append(el('li', `${car.plateNumber}: ${car.make} ${car.model}, ${car.currentMileage.toLocaleString()} km `
      + `(${Math.abs(car.kmUntilService).toLocaleString()} km past its service interval)`));
  });
}

async function loadCars() {
  const cars = await api('/api/vehicles');
  fillSelect(document.getElementById('vehicle'), cars.filter((c) => c.status !== 'Retired'), 'id',
    (c) => `${c.plateNumber} - ${c.make} ${c.model}`, 'Choose a car');
}

async function loadJobs() {
  const status = document.getElementById('filter-status').value;
  const jobs = await api(`/api/maintenance${status ? `?status=${encodeURIComponent(status)}` : ''}`);
  const body = document.getElementById('job-rows');
  body.replaceChildren();
  document.getElementById('jobs-empty').hidden = jobs.length > 0;

  jobs.forEach((job) => {
    const row = el('tr');
    row.append(
      el('td', job.plateNumber),
      el('td', job.type),
      el('td', formatDate(job.startDate)),
      el('td', formatDate(job.endDate)),
      el('td', job.status, `badge ${job.status.toLowerCase()}`),
      el('td', job.cost === null ? '' : job.cost.toLocaleString())
    );
    const actions = el('td', null, 'actions');
    if (job.status === 'Scheduled') {
      const complete = el('button', 'Complete', 'small');
      complete.addEventListener('click', () => completeJob(job));
      const cancel = el('button', 'Cancel', 'small danger');
      cancel.addEventListener('click', () => cancelJob(job));
      actions.append(complete, cancel);
    }
    row.append(actions);
    body.append(row);
  });
}

async function completeJob(job) {
  const costText = window.prompt(`Cost of this ${job.type.toLowerCase()} in EGP (leave empty if unknown):`, '');
  if (costText === null) return;
  const mileageText = window.prompt('Car mileage at the service (km), or leave empty to use the current mileage:', '');
  if (mileageText === null) return;

  const body = { action: 'complete' };
  if (costText.trim() !== '') body.cost = Number(costText);
  if (mileageText.trim() !== '') body.mileageAtService = Number(mileageText);
  try {
    await api(`/api/maintenance/${job.id}`, { method: 'PATCH', body });
    showMessage('page-message', `Maintenance for ${job.plateNumber} completed.`, 'success');
    refresh();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

async function cancelJob(job) {
  if (!window.confirm(`Cancel the ${job.type.toLowerCase()} for ${job.plateNumber}?`)) return;
  try {
    await api(`/api/maintenance/${job.id}`, { method: 'PATCH', body: { action: 'cancel' } });
    showMessage('page-message', 'Maintenance cancelled.', 'success');
    refresh();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

async function schedule(event) {
  event.preventDefault();
  const vehicleId = document.getElementById('vehicle').value;
  const startDate = toIso(document.getElementById('start').value);
  const endDate = toIso(document.getElementById('end').value);
  if (!vehicleId || !startDate || !endDate) {
    showMessage('page-message', 'Choose a car, a start and an end.');
    return;
  }
  const body = { type: document.getElementById('m-type').value, startDate, endDate };
  const notes = document.getElementById('notes').value.trim();
  if (notes) body.notes = notes;

  try {
    await api(`/api/vehicles/${vehicleId}/maintenance`, { method: 'POST', body });
    showMessage('page-message', 'Maintenance scheduled.', 'success');
    document.getElementById('schedule-form').reset();
    refresh();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

async function refresh() {
  try {
    await Promise.all([loadDue(), loadJobs()]);
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

if (user) {
  document.getElementById('schedule-form').addEventListener('submit', schedule);
  document.getElementById('filter-status').addEventListener('change', refresh);
  loadCars().catch((error) => showMessage('page-message', error.message));
  refresh();
}
