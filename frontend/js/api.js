// Shared helpers used by every page.
// The login token is kept in sessionStorage, so it disappears when the tab closes.

const Session = {
  save(token, user) {
    sessionStorage.setItem('token', token);
    sessionStorage.setItem('user', JSON.stringify(user));
  },
  token() {
    return sessionStorage.getItem('token');
  },
  user() {
    try {
      return JSON.parse(sessionStorage.getItem('user'));
    } catch (error) {
      return null;
    }
  },
  clear() {
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
  },
  isAdmin() {
    const user = Session.user();
    return Boolean(user && user.role === 'FleetAdmin');
  }
};

// Calls one of the three APIs and returns the JSON body.
// Default is the Fleet API; pass { base: BOOKING_API_URL } or { base: TRIPS_API_URL } for the others.
// The same login token is sent to all three (they share one JWT_SECRET).
// Throws an Error with the server's message for any 4xx/5xx answer.
async function api(path, { method = 'GET', body, base = FLEET_API_URL } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (Session.token()) headers.Authorization = `Bearer ${Session.token()}`;

  let response;
  try {
    response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (error) {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }

  if (response.status === 401 && path !== '/api/auth/login') {
    Session.clear();
    window.location.href = 'index.html';
    throw new Error('Please log in again.');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data.error && data.error.message) || `Request failed (${response.status}).`);
  }
  return data;
}

// Creates an element with text set through textContent (never innerHTML),
// so text typed by users can never run as HTML or script (stored XSS defence).
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function showMessage(target, text, kind = 'error') {
  const box = document.getElementById(target);
  box.textContent = text;
  box.className = `message ${kind}`;
  box.hidden = !text;
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

// Redirects to the login page if nobody is logged in, and builds the top bar.
function requireLogin({ adminOnly = false } = {}) {
  const user = Session.user();
  if (!Session.token() || !user) {
    window.location.href = 'index.html';
    return null;
  }
  if (adminOnly && user.role !== 'FleetAdmin') {
    window.location.href = 'vehicles.html';
    return null;
  }

  document.getElementById('who').textContent = `${user.name} (${user.role === 'FleetAdmin' ? 'Fleet Admin' : 'Employee'})`;
  document.querySelectorAll('.admin-only').forEach((node) => { node.hidden = user.role !== 'FleetAdmin'; });
  // Shared menu: only show a teammate's page once that service has a real address.
  const configured = { booking: BOOKING_API_URL, trips: TRIPS_API_URL };
  document.querySelectorAll('nav [data-service]').forEach((link) => {
    const url = configured[link.dataset.service] || '';
    if (!url || url.includes('YOUR-')) link.hidden = true;
  });
  document.getElementById('logout').addEventListener('click', () => {
    Session.clear();
    window.location.href = 'index.html';
  });
  return user;
}

function fillSelect(select, items, valueKey, labelFn, placeholder) {
  select.replaceChildren();
  if (placeholder) {
    const option = el('option', placeholder);
    option.value = '';
    select.append(option);
  }
  items.forEach((item) => {
    const option = el('option', labelFn(item));
    option.value = item[valueKey];
    select.append(option);
  });
}

// datetime-local input value -> ISO string the API accepts
function toIso(inputValue) {
  return inputValue ? new Date(inputValue).toISOString() : '';
}
