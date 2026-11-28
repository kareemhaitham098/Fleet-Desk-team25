// Sign-up page. The page checks the same rules as the server, to help the user;
// the Fleet API checks them again and decides (role is always Employee).

if (Session.token()) window.location.href = AFTER_LOGIN;

const COMMON = ['password', 'password1', 'password123', 'qwerty123', 'qwertyuiop', '1234567890', '12345678910', 'iloveyou1', 'letmein123', 'welcome123', 'admin12345'];
let allowedDomains = [];

getSignupSettings().then((settings) => {
  if (!settings.enabled) {
    document.getElementById('register-form').hidden = true;
    document.getElementById('domain-note').textContent = 'Sign-up is switched off. Ask your Fleet Admin for an account.';
    return;
  }
  allowedDomains = settings.domains;
  const list = allowedDomains.map((d) => `@${d}`).join(' or ');
  document.getElementById('domain-note').textContent = `Use your company email (${list}).`;
  document.getElementById('email').placeholder = `name@${allowedDomains[0]}`;
  check();
});

const field = (id) => document.getElementById(id);

function rules() {
  const email = field('email').value.trim().toLowerCase();
  const password = field('password').value;
  const local = email.split('@')[0];
  return {
    length: password.length >= 10,
    mix: /[A-Za-z]/.test(password) && /[0-9]/.test(password),
    email: password.length > 0 && !(local.length >= 3 && password.toLowerCase().includes(local)),
    match: password.length > 0 && password === field('confirm').value
  };
}

function emailProblem() {
  const email = field('email').value.trim().toLowerCase();
  if (!email) return '';
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return 'That does not look like an email address.';
  if (allowedDomains.length && !allowedDomains.includes(email.split('@')[1])) {
    return `Only company emails can sign up (${allowedDomains.map((d) => `@${d}`).join(' or ')}).`;
  }
  return '';
}

function check() {
  const r = rules();
  document.querySelectorAll('[data-rule]').forEach((li) => li.classList.toggle('ok', Boolean(r[li.dataset.rule])));
  const password = field('password').value;
  let score = 0;
  if (password.length >= 10) score += 1;
  if (password.length >= 14) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  field('strength').value = score;

  const problem = emailProblem();
  field('email-hint').textContent = problem;
  field('email').setAttribute('aria-invalid', String(Boolean(problem)));
  const nameOk = field('name').value.trim().length >= 2;
  const emailOk = field('email').value.trim() && !problem;
  field('register-button').disabled = !(nameOk && emailOk && r.length && r.mix && r.email && r.match);
}

['name', 'email', 'password', 'confirm'].forEach((id) => field(id).addEventListener('input', check));

field('register-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  check();
  if (field('register-button').disabled) return;
  const password = field('password').value;
  if (COMMON.includes(password.toLowerCase())) {
    showMessage('register-message', 'This password is too common. Choose another one.');
    return;
  }

  const button = field('register-button');
  button.disabled = true;
  button.textContent = 'Creating your account...';
  showMessage('register-message', '');
  try {
    const result = await api('/api/auth/register', {
      method: 'POST',
      body: { name: field('name').value.trim(), email: field('email').value.trim(), password }
    });
    Session.save(result.token, result.user);   // signed up = logged in
    window.location.href = AFTER_LOGIN;
  } catch (error) {
    showMessage('register-message', error.message);
    button.disabled = false;
    button.textContent = 'Create account';
  }
});
