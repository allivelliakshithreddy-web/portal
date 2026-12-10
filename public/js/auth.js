document.addEventListener('DOMContentLoaded', () => {
  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn) {
    themeBtn.addEventListener('click', toggleTheme);
  }

  const errorBox = document.getElementById('auth-error');
  const params = new URLSearchParams(window.location.search);
  if (params.get('error') === 'unauthorized' && errorBox) {
    errorBox.textContent = 'Unauthorized access. Please sign in with the appropriate account.';
    errorBox.classList.remove('hidden');
  }

  function showError(msg) {
    if (!errorBox) return;
    errorBox.textContent = msg;
    errorBox.classList.remove('hidden');
  }

  function clearError() {
    if (!errorBox) return;
    errorBox.classList.add('hidden');
    errorBox.textContent = '';
  }

  const studentLoginForm = document.getElementById('student-login-form');
  if (studentLoginForm) {
    studentLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const btn = document.getElementById('login-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Signing in...';
      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: {
            identifier: studentLoginForm.identifier.value.trim(),
            password: studentLoginForm.password.value,
          },
        });
        window.location.href = '/dashboard';
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Sign In to Student Portal';
      }
    });
  }

  const registerForm = document.getElementById('student-register-form');
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const password = registerForm.password.value;
      const confirm = registerForm.confirmPassword.value;
      if (password !== confirm) {
        showError('Passwords do not match.');
        return;
      }
      const btn = document.getElementById('register-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Creating account...';
      try {
        await api('/api/auth/register', {
          method: 'POST',
          body: {
            fullName: registerForm.fullName.value.trim(),
            registrationNo: registerForm.registrationNo.value.trim(),
            email: registerForm.email.value.trim(),
            phone: registerForm.phone.value.trim(),
            department: registerForm.department.value.trim(),
            semester: Number(registerForm.semester.value),
            password,
          },
        });
        window.location.href = '/dashboard';
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Register & Open Study Portal';
      }
    });
  }

  const adminLoginForm = document.getElementById('admin-login-form');
  if (adminLoginForm) {
    adminLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const btn = document.getElementById('admin-login-btn');
      btn.disabled = true;
      btn.textContent = 'Verifying...';
      try {
        await api('/api/auth/admin/login', {
          method: 'POST',
          body: {
            email: adminLoginForm.email.value.trim(),
            password: adminLoginForm.password.value,
          },
        });
        window.location.href = '/admin';
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Verify & Enter Admin Portal';
      }
    });
  }
});
