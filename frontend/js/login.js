// Login page. The real checks (password, lockout, rate limit) happen on the server.

if (Session.token()) window.location.href = AFTER_LOGIN;

getSignupSettings().then((settings) => {
  document.getElementById(settings.enabled ? 'signup-link' : 'signup-off').hidden = false;
});

// Coming back from "Create account" with the email already filled in.
const remembered = new URLSearchParams(window.location.search).get('email');
if (remembered) document.getElementById('email').value = remembered;

document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  const button = document.getElementById('login-button');

  emailInput.setAttribute('aria-invalid', String(!email));
  passwordInput.setAttribute('aria-invalid', String(!password));
  if (!email || !password) {
    showMessage('login-message', 'Enter your email and password.');
    return;
  }

  button.disabled = true;
  button.textContent = 'Logging in...';
  showMessage('login-message', '');
  try {
    const result = await api('/api/auth/login', { method: 'POST', body: { email, password } });
    Session.save(result.token, result.user);
    window.location.href = AFTER_LOGIN;
  } catch (error) {
    showMessage('login-message', error.message);
    passwordInput.value = '';
    passwordInput.focus();
  } finally {
    button.disabled = false;
    button.textContent = 'Log in';
  }
});
