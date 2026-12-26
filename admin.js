
'use strict';

// ======================================
// GOMOKU ADMIN CENTER
// ======================================

const socket = io();

const $ = id => document.getElementById(id);

const login = $('adminLoginBtn');
const close = $('adminCloseTournamentBtn');
const reset = $('adminResetChallengeBtn');

let authenticated = false;
let pending = null;
let timer = null;


// ======================================
// ADMIN STATUS
// ======================================

function status(message) {

  $('adminStatus').textContent = message;

}


function clearPending() {

  clearTimeout(timer);

  timer = null;
  pending = null;

  login.disabled = false;
  close.disabled = false;
  reset.disabled = false;

  close.textContent = 'Close Tournament';

  reset.textContent = 'Reset Challenge Data';

}


// ======================================
// ADMIN SECURITY
// ======================================

function lock(message) {

  authenticated = false;

  clearPending();

  $('adminControls').hidden = true;

  $('adminLoginSection').hidden = false;

  $('adminPassword').value = '';

  status(message);

}


function ready() {

  if (!socket.connected || !authenticated) {

    status('Administrator login required.');

    return false;

  }

  if (pending) {

    status('Please wait for the current request.');

    return false;

  }

  return true;

}


// ======================================
// SERVER REQUESTS
// ======================================

function request(kind, event, payload, message) {

  pending = kind;

  login.disabled = true;
  close.disabled = true;
  reset.disabled = true;

  status(message);

  timer = setTimeout(() => {

    if (kind === 'login') {

      lock('Login timed out. Reconnecting securely.');

      socket.disconnect();

      socket.connect();

    } else {

      clearPending();

      status(
        'No confirmation received. ' +
        'Verify the server result before retrying.'
      );

    }

  }, 15000);

  if (payload === undefined) {

    socket.emit(event);

  } else {

    socket.emit(event, payload);

  }

}


// ======================================
// SOCKET CONNECTION
// ======================================

socket.on('connect', () => {

  lock('Connected. Administrator login required.');

});


socket.on('disconnect', () => {

  lock('Disconnected. Log in again after reconnection.');

});


socket.on('connect_error', () => {

  lock('Unable to connect to server.');

});


// ======================================
// ADMIN LOGIN
// ======================================

login.addEventListener('click', () => {

  if (pending) return;

  if (!socket.connected) {

    return status('Server not connected.');

  }

  const password = $('adminPassword').value;

  if (!password) {

    return status('Enter the admin password.');

  }

  request(
    'login',
    'adminLogin',
    { password },
    'Checking admin access…'
  );

  $('adminPassword').value = '';

});


$('adminPassword').addEventListener(
  'keydown',
  e => {

    if (e.key === 'Enter') {

      login.click();

    }

  }
);


socket.on('adminLoginSuccess', () => {

  if (
    pending !== 'login' ||
    !socket.connected
  ) return;

  clearPending();

  authenticated = true;

  $('adminLoginSection').hidden = true;

  $('adminControls').hidden = false;

  showPanel('dashboard');

  status('Admin access granted.');

});


// ======================================
// ADMIN LOGOUT
// ======================================

$('adminLogoutBtn').addEventListener(
  'click',
  () => {

    lock('Logged out.');

    socket.disconnect();

    socket.connect();

  }
);


// ======================================
// CLOSE REGULAR TOURNAMENT
// ======================================

close.addEventListener('click', () => {

  if (!ready()) return;

  const code = $('adminTournamentCode')
    .value
    .trim()
    .toUpperCase();

  if (!code) {

    return status('Enter a tournament code.');

  }

  const confirmed = window.confirm(
    `Close tournament ${code}? ` +
    'Active matches may be interrupted.'
  );

  if (!confirmed) return;

  request(
    'close',
    'adminCloseTournament',
    { code },
    `Closing tournament ${code}…`
  );

});


// ======================================
// RESET CHALLENGE DATA
// ======================================

reset.addEventListener('click', () => {

  if (!ready()) return;

  const confirmation = window.prompt(
    'This may erase all Ranked Challenge progress. ' +
    'Type RESET to confirm.'
  );

  if (confirmation !== 'RESET') return;

  request(
    'reset',
    'adminResetChallengeData',
    undefined,
    'Resetting Challenge data…'
  );

});


// ======================================
// TOURNAMENT CLOSED RESPONSE
// ======================================

socket.on(
  'adminTournamentClosed',
  ({ code, message } = {}) => {

    if (!authenticated) return;

    if (pending === 'close') {

      clearPending();

    }

    $('adminTournamentCode').value = '';

    status(
      message ||
      `Tournament ${code || ''} closed.`
    );

  }
);


// ======================================
// CHALLENGE RESET RESPONSE
// ======================================

socket.on(
  'adminChallengeReset',
  ({ message } = {}) => {

    if (!authenticated) return;

    if (pending === 'reset') {

      clearPending();

    }

    status(
      message ||
      'Challenge data reset.'
    );

  }
);


// ======================================
// ADMIN ERRORS
// ======================================

socket.on(
  'adminError',
  ({ message } = {}) => {

    clearPending();

    status(
      message ||
      'Admin error.'
    );

  }
);


// ======================================
// ADMIN NAVIGATION
// ======================================

function showPanel(name) {

  document
    .querySelectorAll('[data-view]')
    .forEach(el => {

      el.hidden = el.dataset.view !== name;

    });

  document
    .querySelectorAll('[data-panel]')
    .forEach(el => {

      el.classList.toggle(
        'active',
        el.dataset.panel === name
      );

    });

}


document
  .querySelectorAll('[data-panel]')
  .forEach(el => {

    el.addEventListener('click', () => {

      if (authenticated) {

        showPanel(el.dataset.panel);

      }

    });

  });


// ======================================
// TOURNAMENT QUALIFICATION PREVIEW
// ======================================

function previewRules() {

  $('pointsFields').hidden =
    !$('requirePoints').checked;

  const level =
    $('qualificationLevel').value;

  const requirements = [

    level === '0'
      ? 'No minimum level'
      : `Level ${level} or higher`

  ];

  if ($('requirePoints').checked) {

    requirements.push(
      `${$('minimumPoints').value || '0'} minimum points`
    );

  }

  if ($('manualApproval').checked) {

    requirements.push(
      'administrator approval'
    );

  }

  $('qualificationPreview').textContent =
    'Draft qualification: ' +
    requirements.join(' + ') +
    '.';

}


[
  'qualificationLevel',
  'requirePoints',
  'minimumPoints',
  'manualApproval'
].forEach(id => {

  $(id).addEventListener(
    'input',
    previewRules
  );

});


previewRules();


// ======================================
// END GOMOKU ADMIN CENTER
// ======================================
