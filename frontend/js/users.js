// Account management page (Fleet Admin only).
// The server checks the role on every call (routes/users.js); redirecting employees
// away from this page is only for convenience.

const user = requireLogin({ adminOnly: true });

const ROLE_LABEL = { Employee: 'Employee', FleetAdmin: 'Fleet Admin' };

// Random starting password from the browser's secure random generator.
function generatePassword() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const bytes = crypto.getRandomValues(new Uint32Array(14));
  let result = '';
  bytes.forEach((n, i) => {
    const pool = i === 0 ? letters : i === 1 ? digits : all;
    result += pool[n % pool.length];
  });
  return result;
}

function statusText(account) {
  if (account.disabled) return 'Disabled';
  if (account.locked) return `Locked until ${formatDate(account.lockedUntil)}`;
  return 'Active';
}

async function change(account, body, successText) {
  try {
    await api(`/api/users/${account.id}`, { method: 'PATCH', body });
    showMessage('page-message', successText, 'success');
    await loadUsers();
  } catch (error) {
    showMessage('page-message', error.message);
  }
}

async function loadUsers() {
  const accounts = await api('/api/users');
  const rows = document.getElementById('user-rows');
  rows.replaceChildren();

  accounts.forEach((account) => {
    const isMe = user && account.id === user.id;
    const row = el('tr');
    const status = statusText(account);
    row.append(
      el('td', isMe ? `${account.name} (you)` : account.name),
      el('td', account.email),
      el('td', ROLE_LABEL[account.role] || account.role),
      el('td', status, `badge ${status === 'Active' ? 'available' : 'retired'}`),
      el('td', formatDate(account.createdAt))
    );

    const actions = el('td', null, 'actions');
    if (!isMe) {
      const other = account.role === 'FleetAdmin' ? 'Employee' : 'FleetAdmin';
      const roleButton = el('button', `Make ${ROLE_LABEL[other]}`, 'small secondary');
      roleButton.addEventListener('click', () => {
        if (window.confirm(`Change ${account.name} to ${ROLE_LABEL[other]}?`)) {
          change(account, { role: other }, `${account.name} is now ${ROLE_LABEL[other]}.`);
        }
      });
      actions.append(roleButton);
    }
    if (account.locked) {
      const unlock = el('button', account.disabled ? 'Enable' : 'Unlock', 'small');
      unlock.addEventListener('click', () => change(account, { action: 'unlock' }, `${account.name} can log in again.`));
      actions.append(unlock);
    } else if (!isMe) {
      const disable = el('button', 'Disable', 'small secondary');
      disable.addEventListener('click', () => {
        if (window.confirm(`Disable ${account.name}? They will not be able to log in.`)) {
          change(account, { action: 'disable' }, `${account.name} is disabled.`);
        }
      });
      actions.append(disable);
    }
    const reset = el('button', 'Reset password', 'small secondary');
    reset.addEventListener('click', () => {
      const newPassword = generatePassword();
      if (window.confirm(`Set a new password for ${account.name}?\nThe new password will be shown once.`)) {
        change(account, { password: newPassword }, `New password for ${account.email}: ${newPassword} (give it to them privately).`);
      }
    });
    actions.append(reset);
    row.append(actions);
    rows.append(row);
  });
}

document.getElementById('generate').addEventListener('click', () => {
  document.getElementById('password').value = generatePassword();
});

document.getElementById('user-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const body = {
    name: document.getElementById('name').value.trim(),
    email: document.getElementById('email').value.trim(),
    role: document.getElementById('role').value,
    password: document.getElementById('password').value
  };
  try {
    const created = await api('/api/users', { method: 'POST', body });
    showMessage('page-message', `Account created for ${created.email}. Give them the starting password privately.`, 'success');
    event.target.reset();
    await loadUsers();
  } catch (error) {
    showMessage('page-message', error.message);
  }
});

if (user) loadUsers().catch((error) => showMessage('page-message', error.message));
