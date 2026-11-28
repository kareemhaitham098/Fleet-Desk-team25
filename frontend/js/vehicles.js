// Cars page: everyone sees the list; the Fleet Admin can add, edit and retire cars.

const user = requireLogin();
const isAdmin = Session.isAdmin();
let cars = [];

if (isAdmin) {
  ['Mileage (km)', 'Next service in', 'Actions'].forEach((title) => {
    document.getElementById('table-head').append(el('th', title));
  });
}

async function loadCars() {
  const params = new URLSearchParams();
  const type = document.getElementById('filter-type').value;
  const status = document.getElementById('filter-status').value;
  if (type) params.set('type', type);
  if (status) params.set('status', status);

  try {
    cars = await api(`/api/vehicles?${params}`);
    renderCars();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

function renderCars() {
  const body = document.getElementById('car-rows');
  body.replaceChildren();
  document.getElementById('empty').hidden = cars.length > 0;

  cars.forEach((car) => {
    const row = el('tr');
    row.append(
      el('td', car.plateNumber),
      el('td', `${car.make} ${car.model} (${car.year})`),
      el('td', car.type),
      el('td', car.seats),
      el('td', car.status, `badge ${car.status.toLowerCase()}`)
    );

    if (isAdmin) {
      row.append(el('td', car.currentMileage.toLocaleString()));
      row.append(el('td', car.kmUntilService <= 0 ? 'Due now' : `${car.kmUntilService.toLocaleString()} km`,
        car.kmUntilService <= 0 ? 'warning' : ''));

      const actions = el('td', null, 'actions');
      if (car.status !== 'Retired') {
        const edit = el('button', 'Edit', 'small secondary');
        edit.addEventListener('click', () => startEdit(car));
        const retire = el('button', 'Retire', 'small danger');
        retire.addEventListener('click', () => retireCar(car));
        actions.append(edit, retire);
      }
      row.append(actions);
    }
    body.append(row);
  });
}

function readForm() {
  const number = (id) => (document.getElementById(id).value === '' ? undefined : Number(document.getElementById(id).value));
  return {
    plateNumber: document.getElementById('plateNumber').value.trim(),
    make: document.getElementById('make').value.trim(),
    model: document.getElementById('model').value.trim(),
    year: number('year'),
    type: document.getElementById('type').value,
    seats: number('seats'),
    currentMileage: number('currentMileage'),
    serviceIntervalKm: number('serviceIntervalKm')
  };
}

function startEdit(car) {
  document.getElementById('car-id').value = car.id;
  ['plateNumber', 'make', 'model', 'year', 'type', 'seats', 'serviceIntervalKm'].forEach((field) => {
    document.getElementById(field).value = car[field];
  });
  // Mileage changes only through trips (Trip, Fuel & Reporting service), not here.
  document.getElementById('mileage-label').hidden = true;
  document.getElementById('form-title').textContent = `Edit ${car.plateNumber}`;
  document.getElementById('save-button').textContent = 'Save changes';
  document.getElementById('cancel-edit').hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
  document.getElementById('car-form').reset();
  document.getElementById('car-id').value = '';
  document.getElementById('mileage-label').hidden = false;
  document.getElementById('form-title').textContent = 'Add a car';
  document.getElementById('save-button').textContent = 'Add car';
  document.getElementById('cancel-edit').hidden = true;
}

async function saveCar(event) {
  event.preventDefault();
  const data = readForm();
  const id = document.getElementById('car-id').value;

  if (!data.plateNumber || !data.make || !data.model || !data.year || !data.seats) {
    showMessage('page-message', 'Fill in plate number, make, model, year and seats.');
    return;
  }

  try {
    if (id) {
      delete data.currentMileage;
      await api(`/api/vehicles/${id}`, { method: 'PATCH', body: data });
      showMessage('page-message', `${data.plateNumber} updated.`, 'success');
    } else {
      await api('/api/vehicles', { method: 'POST', body: data });
      showMessage('page-message', `${data.plateNumber} added.`, 'success');
    }
    resetForm();
    loadCars();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

async function retireCar(car) {
  if (!window.confirm(`Retire ${car.plateNumber}? It will no longer be bookable.`)) return;
  try {
    await api(`/api/vehicles/${car.id}`, { method: 'PATCH', body: { status: 'Retired' } });
    showMessage('page-message', `${car.plateNumber} retired.`, 'success');
    loadCars();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

if (user) {
  document.getElementById('filter-type').addEventListener('change', loadCars);
  document.getElementById('filter-status').addEventListener('change', loadCars);
  if (isAdmin) {
    document.getElementById('car-form').addEventListener('submit', saveCar);
    document.getElementById('cancel-edit').addEventListener('click', resetForm);
  }
  loadCars();
}
