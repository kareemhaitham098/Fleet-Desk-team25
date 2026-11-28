// Shared by the login and sign-up pages: show/hide password and the Caps Lock warning.

document.querySelectorAll('.password-toggle').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.target);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.textContent = show ? 'Hide' : 'Show';
    button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    input.focus();
  });
});

document.querySelectorAll('input[type="password"]').forEach((input) => {
  const warn = (event) => {
    const caps = document.getElementById('caps');
    if (caps && event.getModifierState) caps.hidden = !event.getModifierState('CapsLock');
  };
  input.addEventListener('keyup', warn);
  input.addEventListener('keydown', warn);
});

// Where to go after logging in or signing up.
const AFTER_LOGIN = 'bookings.html';

// Asks the Fleet API whether self-registration is on; never throws.
async function getSignupSettings() {
  try {
    return await api('/api/auth/signup-settings');
  } catch (error) {
    return { enabled: false, domains: [] };
  }
}
