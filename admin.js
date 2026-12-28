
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


// ============================================
// OFFICIAL CHAMPIONSHIPS - PHASE 2
// ============================================

let officialEditingId = null;
let officialListVersion = 0;

const officialStatusLabels = {
  draft: 'Draft',
  published: 'Published',
  registration_open: 'Registration Open',
  registration_closed: 'Registration Closed',
  registration_full: 'Registration Full',
  in_progress: 'In Progress',
  finished: 'Finished',
  cancelled: 'Cancelled'
};

// ============================================
// RESET EDIT MODE
// ============================================

function clearOfficialEditMode() {

  officialEditingId = null;

  createOfficial.textContent =
    'Save Championship Draft';

  const saveRules = $('saveTournamentRules');

  if (saveRules) {
    saveRules.disabled = true;
  }

  const cancel = $('cancelOfficialEdit');

  if (cancel) {
    cancel.hidden = true;
  }
}

const cancelOfficialEdit =
  document.createElement('button');

cancelOfficialEdit.id = 'cancelOfficialEdit';
cancelOfficialEdit.type = 'button';
cancelOfficialEdit.className =
  'action official-secondary';

cancelOfficialEdit.textContent = 'Cancel Edit';
cancelOfficialEdit.hidden = true;

createOfficial.after(cancelOfficialEdit);

cancelOfficialEdit.addEventListener('click', () => {

  if (!ready()) return;

  clearOfficialEditMode();

  $('officialName').value = '';

  status('Edit cancelled.');
});

socket.on('disconnect', clearOfficialEditMode);

// ============================================
// SECURE ADMIN REQUEST
// ============================================

function officialRequest(event, data, callback) {

  if (!ready()) return;

  const version = sessionVersion;

  savingOfficial = true;

  createOfficial.disabled = true;
  close.disabled = true;
  reset.disabled = true;

  status('Processing championship request...');

  socket.timeout(15000).emit(
    event,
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

      if (err) {

        status(
          'No confirmation received. ' +
          'Refresh the championship list.'
        );

        loadOfficial();
        return;
      }

      if (!result?.success) {

        status(
          result?.message ||
          'Championship request failed.'
        );

        loadOfficial();
        return;
      }

      status(
        result.message ||
        'Championship request completed.'
      );

      if (callback) {
        callback(result);
      }
    }
  );
}

// ============================================
// BUTTON CREATION
// ============================================

function officialButton(
  container,
  label,
  className,
  handler,
  disabled = false
) {

  const button =
    document.createElement('button');

  button.type = 'button';
  button.textContent = label;
  button.className = className || '';
  button.disabled = disabled;

  button.addEventListener('click', handler);

  container.appendChild(button);

  return button;
}

// ============================================
// CHAMPIONSHIP DETAILS
// ============================================

function officialDetailsText(item) {

  const r = item.rules || {};

  return [
    `Name: ${item.name}`,
    `Status: ${
      officialStatusLabels[item.status] ||
      item.status ||
      'Draft'
    }`,
    `Maximum participants: ${item.capacity}`,
    `Start: ${
      new Date(item.starts_at).toLocaleString()
    }`,
    `Format: ${item.format}`,
    `Minimum level: ${r.level || 'None'}`,
    `Minimum points: ${r.points ?? 'None'}`,
    `Admin approval: ${r.approval ? 'Yes' : 'No'}`,
    `Personal codes required: ${r.codes ? 'Yes' : 'No'}`,
    `Notifications: ${r.notify ? 'Yes' : 'No'}`,
    `Wins per series: ${r.wins}`,
    `Seconds per turn: ${r.seconds}`,
    `Absence period: ${r.absence} minutes`,
    `Additional rules: ${r.extra || 'None'}`,
    `Internal ID: ${item.id}`
  ].join('\n');
}

// ============================================
// EDIT EXISTING CHAMPIONSHIP
// ============================================

function editOfficialChampionship(item) {

  if (!ready()) return;

  const r = item.rules || {};

  officialEditingId = item.id;

  const saveRules = $('saveTournamentRules');

if (saveRules) {
  saveRules.disabled = false;
}

  $('officialName').value = item.name;
  $('officialCapacity').value = item.capacity;
  $('officialFormat').value = item.format;

  const date = new Date(item.starts_at);

  const localDate = new Date(
    date.getTime() -
    date.getTimezoneOffset() * 60000
  );

  $('officialStart').value =
    localDate.toISOString().slice(0, 16);

  $('requireLevel').checked =
    Number(r.level) > 0;

  $('qualificationLevel').value =
    String(r.level || 0);

  $('requirePoints').checked =
    r.points !== null &&
    r.points !== undefined;

  $('minimumPoints').value =
    r.points ?? 100;

  $('manualApproval').checked =
    Boolean(r.approval);

  $('autoCode').checked =
    Boolean(r.codes);

  $('autoNotify').checked =
    Boolean(r.notify);

  $('seriesWins').value = r.wins ?? 4;
  $('turnSeconds').value = r.seconds ?? 120;
  $('absenceMinutes').value = r.absence ?? 10;
  $('customRules').value = r.extra || '';

  previewRules();

  createOfficial.textContent =
    'Save Championship Changes';

  cancelOfficialEdit.hidden = false;

  showPanel('official');

  $('officialName').scrollIntoView({
    behavior: 'smooth',
    block: 'center'
  });

  status(`Editing championship: ${item.name}`);
}

// ============================================
// CHANGE CHAMPIONSHIP STATUS
// ============================================

function changeOfficialStatus(item, action, label) {

  if (!ready()) return;

  const confirmed = window.confirm(
    `${label}?\n\n` +
    `Championship: ${item.name}\n\n` +
    'Confirm this administrative action.'
  );

  if (!confirmed) return;

  officialRequest(
    'officialAdminAction',
    {
      id: item.id,
      action
    },
    () => {
      clearOfficialEditMode();
      loadOfficial();
    }
  );
}

// ============================================
// DELETE DRAFT
// ============================================

function deleteOfficialDraft(item) {

  if (!ready()) return;

  const existing = document.getElementById(
    'officialDeleteDialog'
  );

  if (existing) existing.remove();

  const dialog = document.createElement('dialog');

  dialog.id = 'officialDeleteDialog';
  dialog.style.cssText =
    'padding:24px;border:1px solid #ccc;' +
    'border-radius:12px;width:90%;max-width:420px;';

  const title = document.createElement('h3');
  title.textContent = 'Delete Championship';

  const message = document.createElement('p');
  message.textContent =
    `Permanently delete "${item.name}"? Type DELETE to confirm.`;

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Type DELETE';
  input.style.cssText =
    'width:100%;padding:10px;box-sizing:border-box;';

  const actions = document.createElement('div');
  actions.style.cssText =
    'display:flex;gap:10px;margin-top:20px;';

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';

  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.className = 'danger';
  confirm.textContent = 'Delete Permanently';
  confirm.disabled = true;

  input.addEventListener('input', () => {
    confirm.disabled =
      input.value.trim() !== 'DELETE';
  });

  cancel.addEventListener('click', () => {
    dialog.close();
  });

  confirm.addEventListener('click', () => {

    if (input.value.trim() !== 'DELETE') return;

    dialog.close();

    if (!ready()) return;

    officialRequest(
      'officialAdminDelete',
      { id: item.id },
      () => {
        clearOfficialEditMode();
        loadOfficial();
      }
    );
  });

  const onDisconnect = () => dialog.close();

  socket.once('disconnect', onDisconnect);

  dialog.addEventListener('close', () => {
    socket.off('disconnect', onDisconnect);
    dialog.remove();
  });

  actions.append(cancel, confirm);
  dialog.append(title, message, input, actions);

  document.body.appendChild(dialog);

  dialog.showModal();
  input.focus();
}

// ============================================
// RENDER CHAMPIONSHIP CARD
// ============================================

function renderOfficialCard(item) {

  const currentStatus =
    item.status || 'draft';

  const card = document.createElement('div');

  card.className = 'official-card';

  const title = document.createElement('h3');

  title.textContent = item.name;

  card.appendChild(title);

  const badge = document.createElement('span');

  badge.className = 'official-status';

  if (Object.hasOwn(
    officialStatusLabels,
    currentStatus
  )) {
    badge.classList.add(currentStatus);
  }

  badge.textContent =
    officialStatusLabels[currentStatus] ||
    currentStatus;

  card.appendChild(badge);

  const summary = document.createElement('div');

  summary.className = 'official-details';

  summary.textContent = [
    `Maximum participants: ${item.capacity}`,
    `Format: ${item.format}`,
    `Minimum level: ${item.rules?.level || 'None'}`,
    `Minimum points: ${item.rules?.points ?? 'None'}`,
    `Start: ${
      new Date(item.starts_at).toLocaleString()
    }`,
    'Code generation: Not connected yet'
  ].join('\n');

  card.appendChild(summary);

  const actions = document.createElement('div');

  actions.className = 'official-actions';

  card.appendChild(actions);

  // VIEW DETAILS

  officialButton(
    actions,
    'View Details',
    'official-secondary',
    () => {

      officialRequest(
        'officialAdminDetails',
        { id: item.id },
        result => {
          window.alert(
            officialDetailsText(result.item)
          );
        }
      );
    }
  );

  // EDIT

  if (
    currentStatus === 'draft' ||
    currentStatus === 'published'
  ) {

    officialButton(
      actions,
      'Edit Championship',
      '',
      () => editOfficialChampionship(item)
    );
  }

  // PUBLISH

  if (currentStatus === 'draft') {

    officialButton(
      actions,
      'Publish Championship',
      'official-success',
      () => changeOfficialStatus(
        item,
        'publish',
        'Publish championship'
      )
    );
  }

  // OPEN REGISTRATION
  // Disabled until player registration is ready.

  if (
    currentStatus === 'published' ||
    currentStatus === 'registration_closed'
  ) {

    officialButton(
      actions,
      'Open Registration',
      'official-success',
      () => {},
      true
    );
  }

  // CLOSE REGISTRATION

  if (currentStatus === 'registration_open') {

    officialButton(
      actions,
      'Close Registration',
      'warning-button',
      () => changeOfficialStatus(
        item,
        'close',
        'Close registration'
      )
    );
  }

  // START CHAMPIONSHIP
  // Disabled until match engine is connected.

  if (currentStatus === 'registration_closed') {

    officialButton(
      actions,
      'Start Championship',
      'official-success',
      () => {},
      true
    );
  }

  // FINISH CHAMPIONSHIP

  if (currentStatus === 'in_progress') {

    officialButton(
      actions,
      'End Championship',
      'warning-button',
      () => {},
      true
    );
  }

  // CANCEL CHAMPIONSHIP

  if (
    currentStatus !== 'finished' &&
    currentStatus !== 'cancelled'
  ) {

    officialButton(
      actions,
      'Cancel Championship',
      'danger',
      () => changeOfficialStatus(
        item,
        'cancel',
        'Cancel championship'
      )
    );
  }


  // DELETE DRAFT OR CANCELLED CHAMPIONSHIP

  if (
    currentStatus === 'draft' ||
    currentStatus === 'cancelled'
  ) {

    officialButton(
      actions,
      currentStatus === 'draft'
        ? 'Delete Draft'
        : 'Delete Permanently',
      'danger',
      () => deleteOfficialDraft(item)
    );

  }


  return card;
}

// ============================================
// REPLACE OFFICIAL CHAMPIONSHIP LIST
// ============================================

loadOfficial = function () {

  if (!authenticated || !socket.connected) {
    return;
  }

  const version = sessionVersion;
  const requestVersion = ++officialListVersion;
  const list = $('officialList');

  list.textContent = 'Loading championships...';

  socket.timeout(10000).emit(
    'officialAdminList',
    {},
    (err, result) => {

      if (
        !authenticated ||
        version !== sessionVersion ||
        requestVersion !== officialListVersion
      ) {
        return;
      }

      if (
        err ||
        !result?.success ||
        !Array.isArray(result.items)
      ) {

        list.textContent =
          result?.message ||
          'Unable to load championships.';

        return;
      }

      list.replaceChildren();

      updateRulesChampionshipSelect(result.items);

      if (!result.items.length) {

        list.textContent =
          'No official championships created yet.';

        return;
      }

      for (const item of result.items) {

        list.appendChild(
          renderOfficialCard(item)
        );
      }
    }
  );
};

// ============================================
// REFRESH CHAMPIONSHIPS
// ============================================

$('refreshOfficialBtn')?.addEventListener(
  'click',
  () => {

    if (!ready()) return;

    loadOfficial();
  }
);

// ============================================
// SAVE EDITED CHAMPIONSHIP
// ============================================

createOfficial.addEventListener(
  'click',
  event => {

    if (!officialEditingId) return;

    // Prevent original draft creation handler.

    event.preventDefault();
    event.stopImmediatePropagation();

    if (!ready()) return;

    const name =
      $('officialName').value.trim();

    const capacity = readInteger(
      'officialCapacity', 2, 2147483647
    );

    const start = new Date(
      $('officialStart').value
    );

    const level = $('requireLevel').checked
      ? readInteger('qualificationLevel', 1, 5)
      : 0;

    const points = $('requirePoints').checked
      ? readInteger('minimumPoints', 0, 100000000)
      : null;

    const wins =
      readInteger('seriesWins', 1, 100);

    const seconds =
      readInteger('turnSeconds', 1, 86400);

    const absence =
      readInteger('absenceMinutes', 0, 10080);

    if (
      !name ||
      name.length > 100 ||
      capacity === null ||
      !Number.isFinite(start.getTime()) ||
      start.getTime() <= Date.now() ||
      level === null ||
      (
        $('requirePoints').checked &&
        points === null
      ) ||
      wins === null ||
      seconds === null ||
      absence === null
    ) {

      return status(
        'Check all championship settings.'
      );
    }

    const data = {
      id: officialEditingId,
      name,
      capacity,
      start: start.toISOString(),
      format: $('officialFormat').value,

      rules: {
        level,
        points,
        approval: $('manualApproval').checked,
        codes: $('autoCode').checked,
        notify: $('autoNotify').checked,
        wins,
        seconds,
        absence,
        extra: $('customRules').value.trim()
      }
    };

    if (!window.confirm(
      `Save changes to "${name}"?`
    )) {
      return;
    }

    officialRequest(
      'officialAdminUpdate',
      data,
      () => {

        clearOfficialEditMode();

        $('officialName').value = '';

        loadOfficial();
      }
    );
  },
  true
);

// ============================================
// END PHASE 2 ADMIN MANAGEMENT
// ============================================
// ============================================
// SAVE TOURNAMENT RULES
// ============================================

$('saveTournamentRules')?.addEventListener(
  'click',
  () => {

    if (!ready()) return;

    if (!officialEditingId) {
      return status(
        'Select a championship to edit first.'
      );
    }

    createOfficial.click();
  }
);


 
// ============================================
// TOURNAMENT RULES - CHAMPIONSHIP SELECTOR
// ============================================

let rulesChampionships = [];

function updateRulesChampionshipSelect(items) {

  rulesChampionships = items;

  const select = $('rulesChampionshipSelect');

  if (!select) return;

  select.replaceChildren();

  select.add(
    new Option('Select a championship', '')
  );

  for (const item of items) {

    const label =
      officialStatusLabels[item.status] ||
      item.status ||
      'Draft';

    select.add(
      new Option(
        `${item.name} — ${label}`,
        item.id
      )
    );
  }

  select.value = officialEditingId || '';

  $('saveTournamentRules').disabled =
    !officialEditingId || !select.value;

  $('rulesChampionshipInfo').textContent =
    select.value
      ? `Selected championship: ${
          select.selectedOptions[0].textContent
        }`
      : 'No championship selected.';
}

// ============================================
// SELECT AND LOAD CHAMPIONSHIP RULES
// ============================================

$('rulesChampionshipSelect').addEventListener(
  'change',
  function () {

    if (!ready()) {
      this.value = officialEditingId || '';
      return;
    }

    const item = rulesChampionships.find(
      championship =>
        String(championship.id) === this.value
    );

    if (!item) {

      clearOfficialEditMode();

      $('officialName').value = '';

      $('rulesChampionshipInfo').textContent =
        'No championship selected.';

      return;
    }

    const editable =
      item.status === 'draft' ||
      item.status === 'published';

    if (!editable) {

      clearOfficialEditMode();

      $('rulesChampionshipInfo').textContent =
        `${item.name}: Rules cannot be modified ` +
        'in the current championship status.';

      return;
    }

    editOfficialChampionship(item);

    showPanel('rules');

    $('rulesChampionshipInfo').textContent =
      `${item.name} — ${item.capacity} participants`;

    $('saveTournamentRules').disabled = false;

    status(`Editing rules for: ${item.name}`);
  }
);

// ============================================
// REFRESH SELECTOR WHEN OPENING RULES
// ============================================

document.querySelectorAll('[data-panel="rules"]')
  .forEach(button => {

    button.addEventListener('click', () => {

      if (!authenticated) return;

      loadOfficial();
    });
  });

// ============================================
// CLEAR SELECTOR AFTER LOGOUT
// ============================================

socket.on('disconnect', () => {

  rulesChampionships = [];

  updateRulesChampionshipSelect([]);
});

// ============================================
// END TOURNAMENT RULES SELECTOR
// ============================================
