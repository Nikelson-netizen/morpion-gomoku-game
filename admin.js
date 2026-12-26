
'use strict';

// ============================================
// GOMOKU ADMIN CENTER
// ============================================

const socket = io();

const $ = id => document.getElementById(id);

const login = $('adminLoginBtn');
const close = $('adminCloseTournamentBtn');
const reset = $('adminResetChallengeBtn');
const createOfficial = $('createOfficial');

let authenticated = false;
let pending = null;
let timer = null;
let savingOfficial = false;
let sessionVersion = 0;

// ============================================
// ADMIN STATUS
// ============================================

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

  createOfficial.disabled = savingOfficial;

  close.textContent = 'Close Tournament';
  reset.textContent = 'Reset Challenge Data';
}

// ============================================
// ADMIN SECURITY
// ============================================

function lock(message) {
  authenticated = false;
  sessionVersion++;
  savingOfficial = false;

  clearPending();

  $('adminControls').hidden = true;
  $('adminLoginSection').hidden = false;
  $('adminPassword').value = '';
  $('officialList').textContent = 'Login required.';

  status(message);
}

function ready() {
  if (!socket.connected || !authenticated) {
    status('Administrator login required.');
    return false;
  }

  if (pending || savingOfficial) {
    status('Please wait for the current request.');
    return false;
  }

  return true;
}

// ============================================
// SERVER REQUESTS
// ============================================

function request(kind, event, payload, message) {
  pending = kind;

  login.disabled = true;
  close.disabled = true;
  reset.disabled = true;
  createOfficial.disabled = true;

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

// ============================================
// CONNECTION
// ============================================

socket.on('connect', () => {
  lock('Connected. Administrator login required.');
});

socket.on('disconnect', () => {
  lock('Disconnected. Log in again after reconnection.');
});

socket.on('connect_error', () => {
  lock('Unable to connect to server.');
});

// ============================================
// ADMIN LOGIN
// ============================================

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
    'Checking admin access...'
  );

  $('adminPassword').value = '';
});

$('adminPassword').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    login.click();
  }
});

socket.on('adminLoginSuccess', () => {
  if (pending !== 'login' || !socket.connected) {
    return;
  }

  clearPending();

  authenticated = true;

  $('adminLoginSection').hidden = true;
  $('adminControls').hidden = false;

  showPanel('dashboard');

  status('Admin access granted.');

  loadOfficial();
});

// ============================================
// ADMIN LOGOUT
// ============================================

$('adminLogoutBtn').addEventListener('click', () => {
  lock('Logged out.');

  socket.disconnect();
  socket.connect();
});

// ============================================
// ADMIN NAVIGATION
// ============================================

function showPanel(name) {
  document.querySelectorAll('[data-view]')
    .forEach(el => {
      el.hidden = el.dataset.view !== name;
    });

  document.querySelectorAll('[data-panel]')
    .forEach(el => {
      el.classList.toggle(
        'active',
        el.dataset.panel === name
      );
    });
}

document.querySelectorAll('[data-panel]')
  .forEach(el => {
    el.addEventListener('click', () => {
      if (!authenticated) return;

      showPanel(el.dataset.panel);

      if (el.dataset.panel === 'official') {
        loadOfficial();
      }
    });
  });

// ============================================
// REGULAR TOURNAMENTS
// ============================================

close.addEventListener('click', () => {
  if (!ready()) return;

  const code = $('adminTournamentCode')
    .value.trim().toUpperCase();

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
    `Closing tournament ${code}...`
  );
});

socket.on('adminTournamentClosed', ({
  code,
  message
} = {}) => {
  if (!authenticated) return;

  if (pending === 'close') {
    clearPending();
  }

  $('adminTournamentCode').value = '';

  status(
    message || `Tournament ${code || ''} closed.`
  );
});

// ============================================
// RANKED CHALLENGE RESET
// ============================================

reset.addEventListener('click', () => {
  if (!ready()) return;

  const confirmation = window.prompt(
    'WARNING: This may permanently erase all ' +
    'Ranked Challenge progress. ' +
    'Type RESET to confirm.'
  );

  if (confirmation !== 'RESET') {
    return;
  }

  request(
    'reset',
    'adminResetChallengeData',
    undefined,
    'Resetting Challenge data...'
  );
});

socket.on('adminChallengeReset', ({
  message
} = {}) => {
  if (!authenticated) return;

  if (pending === 'reset') {
    clearPending();
  }

  status(message || 'Challenge data reset.');
});

// ============================================
// ADMIN ERRORS
// ============================================

socket.on('adminError', ({
  message
} = {}) => {
  clearPending();

  status(message || 'Administrator error.');
});

// ============================================
// TOURNAMENT RULES
// ============================================

function previewRules() {
  const requireLevel = $('requireLevel').checked;
  const requirePoints = $('requirePoints').checked;

  $('qualificationLevel').disabled = !requireLevel;

  $('pointsFields').hidden = !requirePoints;

  const level = requireLevel
    ? $('qualificationLevel').value
    : '0';

  const requirements = [];

  if (level !== '0') {
    requirements.push(`Level ${level} or higher`);
  } else {
    requirements.push('No minimum level');
  }

  if (requirePoints) {
    const points = $('minimumPoints').value || '0';

    requirements.push(`${points} minimum points`);
  }

  if ($('manualApproval').checked) {
    requirements.push('Administrator approval');
  }

  if ($('autoCode').checked) {
    requirements.push('Personal qualification code');
  }

  $('qualificationPreview').textContent =
    'Draft qualification: ' +
    requirements.join(' + ') +
    '.';
}

[
  'requireLevel',
  'qualificationLevel',
  'requirePoints',
  'minimumPoints',
  'manualApproval',
  'autoCode'
].forEach(id => {
  $(id).addEventListener('input', previewRules);
  $(id).addEventListener('change', previewRules);
});

previewRules();

// ============================================
// LOAD OFFICIAL CHAMPIONSHIPS
// ============================================

function loadOfficial() {
  if (!authenticated || !socket.connected) {
    return;
  }

  const version = sessionVersion;
  const list = $('officialList');

  list.textContent = 'Loading championships...';

  socket.timeout(10000).emit(
    'officialAdminList',
    {},
    (err, result) => {
      if (
        !authenticated ||
        version !== sessionVersion
      ) {
        return;
      }

      if (err) {
        list.textContent =
          'Unable to load championships. ' +
          'Please try again.';
        return;
      }

      if (
        !result?.success ||
        !Array.isArray(result.items)
      ) {
        list.textContent =
          result?.message ||
          'Unable to retrieve championships.';
        return;
      }

      list.replaceChildren();

      if (result.items.length === 0) {
        list.textContent =
          'No official championships created yet.';
        return;
      }

      for (const item of result.items) {
        const line = document.createElement('p');

        line.textContent =
          `${item.name} — ` +
          `${item.capacity} participants — ` +
          `Draft — ${item.id}`;

        list.appendChild(line);
      }
    }
  );
}

// ============================================
// VALIDATION HELPERS
// ============================================

function readInteger(id, minimum, maximum) {
  const raw = $(id).value.trim();

  if (raw === '') {
    return null;
  }

  const value = Number(raw);

  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    return null;
  }

  return value;
}

// ============================================
// CREATE OFFICIAL CHAMPIONSHIP
// ============================================

createOfficial.addEventListener('click', () => {
  if (!ready()) return;

  const name = $('officialName').value.trim();

  if (!name || name.length > 100) {
    return status(
      'Enter a valid championship name.'
    );
  }

  const capacity = readInteger(
    'officialCapacity',
    2,
    2147483647
  );

  if (capacity === null) {
    return status(
      'Enter a valid number of participants.'
    );
  }

  const start = new Date(
    $('officialStart').value
  );

  if (!Number.isFinite(start.getTime())) {
    return status(
      'Choose a valid championship start date.'
    );
  }

  if (start.getTime() <= Date.now()) {
    return status(
      'The championship start date must be in the future.'
    );
  }

  const format = $('officialFormat').value;

  const allowedFormats = [
    'Group stage + knockout',
    'Single elimination',
    'Double elimination',
    'Round robin',
    'Manual scheduling'
  ];

  if (!allowedFormats.includes(format)) {
    return status('Choose a valid format.');
  }

  const requireLevel = $('requireLevel').checked;

  const level = requireLevel
    ? readInteger('qualificationLevel', 1, 5)
    : 0;

  if (level === null) {
    return status(
      'Choose a minimum ranking level from 1 to 5.'
    );
  }

  const requirePoints = $('requirePoints').checked;

  const points = requirePoints
    ? readInteger('minimumPoints', 0, 100000000)
    : null;

  if (requirePoints && points === null) {
    return status(
      'Enter a valid minimum points requirement.'
    );
  }

  const wins = readInteger(
    'seriesWins',
    1,
    100
  );

  if (wins === null) {
    return status(
      'Enter a valid number of wins per series.'
    );
  }

  const seconds = readInteger(
    'turnSeconds',
    1,
    86400
  );

  if (seconds === null) {
    return status(
      'Enter a valid number of seconds per turn.'
    );
  }

  const absence = readInteger(
    'absenceMinutes',
    0,
    10080
  );

  if (absence === null) {
    return status(
      'Enter a valid absence grace period.'
    );
  }

  const extra = $('customRules').value.trim();

  if (extra.length > 10000) {
    return status(
      'Additional rules are too long.'
    );
  }

  // ==========================================
  // CHAMPIONSHIP DATA
  // ==========================================

  const data = {
    name: name,
    capacity: capacity,
    start: start.toISOString(),
    format: format,

    rules: {
      level: level,
      points: points,
      approval: $('manualApproval').checked,
      codes: $('autoCode').checked,
      notify: $('autoNotify').checked,
      wins: wins,
      seconds: seconds,
      absence: absence,
      extra: extra
    }
  };

  // ==========================================
  // CONFIRM CREATION
  // ==========================================

  const confirmed = window.confirm(
    `Create championship draft?\n\n` +
    `Name: ${name}\n` +
    `Maximum participants: ${capacity}\n` +
    `Format: ${format}\n` +
    `Minimum level: ${level || 'None'}\n` +
    `Minimum points: ${points ?? 'None'}\n` +
    `Wins per series: ${wins}\n` +
    `Seconds per turn: ${seconds}\n` +
    `Absence period: ${absence} minutes\n\n` +
    'This championship will not be published yet.'
  );

  if (!confirmed) return;

  const version = sessionVersion;

  savingOfficial = true;

  createOfficial.disabled = true;
  close.disabled = true;
  reset.disabled = true;

  createOfficial.textContent = 'Saving...';

  status('Saving championship draft...');

  // ==========================================
  // SAVE TO SERVER
  // ==========================================

  socket.timeout(15000).emit(
    'officialAdminCreate',
    data,
    (err, result) => {
      if (
        !authenticated ||
        version !== sessionVersion
      ) {
        return;
      }

      savingOfficial = false;

      createOfficial.disabled = false;
      close.disabled = false;
      reset.disabled = false;

      createOfficial.textContent =
        'Save Championship Draft';

      if (err) {
        status(
          'No confirmation received. ' +
          'Check the championship list before retrying.'
        );

        loadOfficial();
        return;
      }

      if (!result?.success) {
        status(
          result?.message ||
          'Unable to save championship draft.'
        );

        return;
      }

      status(
        result.message ||
        'Championship draft saved successfully.'
      );

      $('officialName').value = '';

      loadOfficial();
    }
  );
});

// ============================================
// RESTORE BUTTON ON CONNECTION CHANGES
// ============================================

socket.on('disconnect', () => {
  createOfficial.textContent =
    'Save Championship Draft';
});

// ============================================
// END OF GOMOKU ADMIN CENTER
// ============================================
