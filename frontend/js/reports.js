// Car problem reports. Employees see only their own (the server enforces this);
// the Fleet Admin sees all and can review them or turn one into maintenance.

const user = requireLogin();
const isAdmin = Session.isAdmin();

if (isAdmin) {
  document.getElementById('list-title').textContent = 'All reports';
  document.getElementById('table-head').insertBefore(el('th', 'Reported by'), document.getElementById('table-head').children[2]);
  document.getElementById('table-head').append(el('th', 'Actions'));
}

async function loadCars() {
  const cars = await api('/api/vehicles');
  fillSelect(document.getElementById('vehicle'), cars, 'id', (c) => `${c.plateNumber} - ${c.make} ${c.model}`, 'Choose a car');
}

async function loadReports() {
  const status = document.getElementById('filter-status').value;
  const reports = await api(`/api/vehicle-reports${status ? `?status=${encodeURIComponent(status)}` : ''}`);
  const body = document.getElementById('report-rows');
  body.replaceChildren();
  document.getElementById('empty').hidden = reports.length > 0;

  reports.forEach((report) => {
    const row = el('tr');
    row.append(el('td', report.plateNumber), el('td', report.description));
    if (isAdmin) row.append(el('td', report.reporterName));
    row.append(
      el('td', report.status, `badge ${report.status.toLowerCase()}`),
      el('td', report.adminNote || ''),
      el('td', formatDate(report.createdAt))
    );

    if (isAdmin) {
      const actions = el('td', null, 'actions');
      if (report.status !== 'Fixed') {
        const fixed = el('button', 'Mark fixed', 'small');
        fixed.addEventListener('click', () => review(report, { status: 'Fixed' }));
        actions.append(fixed);
      }
      if (!report.maintenanceId && report.status !== 'Fixed') {
        const book = el('button', 'Book repair', 'small secondary');
        book.addEventListener('click', () => bookRepair(report));
        actions.append(book);
      }
      const note = el('button', 'Add note', 'small secondary');
      note.addEventListener('click', () => {
        const text = window.prompt('Note for the employee:', report.adminNote || '');
        if (text !== null && text.trim()) review(report, { adminNote: text.trim(), status: report.status === 'Open' ? 'Reviewed' : report.status });
      });
      actions.append(note);
      row.append(actions);
    }
    body.append(row);
  });
}

async function review(report, body) {
  try {
    await api(`/api/vehicle-reports/${report.id}`, { method: 'PATCH', body });
    showMessage('page-message', 'Report updated.', 'success');
    loadReports();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

function bookRepair(report) {
  const startText = window.prompt('Repair start (YYYY-MM-DD HH:MM):', '');
  if (!startText) return;
  const endText = window.prompt('Repair end (YYYY-MM-DD HH:MM):', '');
  if (!endText) return;
  const start = new Date(startText.replace(' ', 'T'));
  const end = new Date(endText.replace(' ', 'T'));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    showMessage('page-message', 'Use the format YYYY-MM-DD HH:MM, for example 2026-12-01 09:00.');
    return;
  }
  review(report, {
    adminNote: 'Repair booked',
    maintenance: { type: 'Repair', startDate: start.toISOString(), endDate: end.toISOString() }
  });
}

async function sendReport(event) {
  event.preventDefault();
  const vehicleId = document.getElementById('vehicle').value;
  const description = document.getElementById('description').value.trim();
  if (!vehicleId || description.length < 5) {
    showMessage('page-message', 'Choose a car and describe the problem (at least 5 characters).');
    return;
  }
  try {
    await api('/api/vehicle-reports', { method: 'POST', body: { vehicleId, description } });
    showMessage('page-message', 'Thank you. Your report was sent to the Fleet Admin.', 'success');
    document.getElementById('report-form').reset();
    loadReports();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

if (user) {
  document.getElementById('report-form').addEventListener('submit', sendReport);
  document.getElementById('filter-status').addEventListener('change', () => loadReports().catch((e) => showMessage('page-message', e.message)));
  Promise.all([loadCars(), loadReports()]).catch((error) => showMessage('page-message', error.message));
}
