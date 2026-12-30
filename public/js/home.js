import {
  watchAuthState,
  signInWithGoogle,
  signOutUser,
  createRoom,
  listMyRooms,
  deleteRoom,
  isValidRoomId,
} from './firebase-client.js';

const userBadge = document.getElementById('user-badge');
const btnAuthToggle = document.getElementById('btn-auth-toggle');
const authFallback = document.getElementById('auth-fallback');
const roomNameInput = document.getElementById('room-name-input');
const btnCreateRoom = document.getElementById('btn-create-room');
const joinForm = document.getElementById('join-form');
const joinCodeInput = document.getElementById('join-code-input');
const btnJoinRoom = document.getElementById('btn-join-room');
const myRoomsSection = document.getElementById('my-rooms-section');
const myRoomsList = document.getElementById('my-rooms-list');
const toastEl = document.getElementById('toast');

const TRASH_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

let currentUser = null;
let toastTimer = null;
let recentRooms = [];
let confirmRoomId = null;
let confirmTimer = null;

function showToast(text, level = 'info') {
  toastEl.textContent = text;
  toastEl.className = `toast-banner show ${level}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

function clearDeleteConfirm() {
  if (confirmTimer) {
    clearTimeout(confirmTimer);
    confirmTimer = null;
  }
  confirmRoomId = null;
  myRoomsList.querySelectorAll('.room-delete-btn.confirming').forEach((btn) => {
    btn.classList.remove('confirming');
    btn.innerHTML = TRASH_ICON_SVG;
    btn.setAttribute('aria-label', 'ลบห้อง');
    btn.title = 'ลบห้อง';
  });
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.room-delete-btn')) {
    clearDeleteConfirm();
  }
});

async function ensureSignedIn() {
  if (currentUser) return currentUser;
  const user = await signInWithGoogle(authFallback);
  currentUser = user;
  return user;
}

function renderRecentRooms() {
  myRoomsList.innerHTML = '';
  clearDeleteConfirm();
  if (recentRooms.length === 0) {
    myRoomsSection.classList.add('hidden');
    return;
  }
  myRoomsSection.classList.remove('hidden');
  for (const room of recentRooms.slice(0, 6)) {
    const row = document.createElement('div');
    row.className = 'room-row';

    const info = document.createElement('div');
    info.className = 'room-row-info';
    const title = document.createElement('div');
    title.className = 'room-row-title';
    title.textContent = room.name || room.roomId;
    const sub = document.createElement('div');
    sub.className = 'room-row-code';
    sub.textContent = room.roomId;
    info.append(title, sub);

    const actions = document.createElement('div');
    actions.className = 'room-row-actions';
    const tvLink = document.createElement('a');
    tvLink.href = `/t/${encodeURIComponent(room.roomId)}`;
    tvLink.className = 'btn btn-secondary room-action-btn';
    tvLink.textContent = 'จอทีวี';

    const remoteLink = document.createElement('a');
    remoteLink.href = `/r/${encodeURIComponent(room.roomId)}`;
    remoteLink.className = 'btn btn-ghost room-action-btn';
    remoteLink.textContent = 'รีโมท';

    actions.append(tvLink, remoteLink);

    if (currentUser && room.ownerId === currentUser.uid) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn room-delete-btn';
      delBtn.title = 'ลบห้อง';
      delBtn.setAttribute('aria-label', 'ลบห้อง');
      delBtn.dataset.roomId = room.roomId;
      delBtn.innerHTML = TRASH_ICON_SVG;
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirmRoomId !== room.roomId) {
          clearDeleteConfirm();
          confirmRoomId = room.roomId;
          delBtn.classList.add('confirming');
          delBtn.textContent = 'ลบ?';
          delBtn.setAttribute('aria-label', 'ยืนยันลบห้อง');
          delBtn.title = 'กดอีกครั้งเพื่อลบห้อง';
          confirmTimer = setTimeout(clearDeleteConfirm, 4000);
          return;
        }
        if (confirmTimer) {
          clearTimeout(confirmTimer);
          confirmTimer = null;
        }
        confirmRoomId = null;
        delBtn.disabled = true;
        delBtn.textContent = '...';
        try {
          await deleteRoom(room.roomId);
          recentRooms = recentRooms.filter((r) => r.roomId !== room.roomId);
          renderRecentRooms();
          showToast('ลบห้องแล้ว', 'success');
        } catch {
          delBtn.disabled = false;
          delBtn.classList.remove('confirming');
          delBtn.innerHTML = TRASH_ICON_SVG;
          delBtn.setAttribute('aria-label', 'ลบห้อง');
          delBtn.title = 'ลบห้อง';
          showToast('ลบห้องไม่สำเร็จ', 'error');
        }
      });
      actions.append(delBtn);
    }

    row.append(info, actions);
    myRoomsList.appendChild(row);
  }
}

async function loadRecentRooms(user) {
  myRoomsList.innerHTML = '';
  try {
    recentRooms = await listMyRooms(user);
    renderRecentRooms();
  } catch {
    showToast('โหลดห้องไม่สำเร็จ', 'error');
  }
}

watchAuthState((user) => {
  currentUser = user;
  if (user) {
    userBadge.textContent = user.displayName || 'บัญชีผู้ใช้';
    userBadge.classList.remove('hidden');
    btnAuthToggle.textContent = 'ออก';
    authFallback.classList.add('hidden');
    loadRecentRooms(user);
  } else {
    recentRooms = [];
    clearDeleteConfirm();
    userBadge.classList.add('hidden');
    btnAuthToggle.textContent = 'เข้าสู่ระบบ';
    myRoomsSection.classList.add('hidden');
  }
});

btnAuthToggle.addEventListener('click', async () => {
  try {
    if (currentUser) {
      await signOutUser();
    } else {
      await signInWithGoogle(authFallback);
    }
  } catch {
    showToast('เข้าสู่ระบบไม่สำเร็จ', 'error');
  }
});

btnCreateRoom.addEventListener('click', async () => {
  btnCreateRoom.disabled = true;
  try {
    const user = await ensureSignedIn();
    if (!user) return;
    const roomId = await createRoom(user, roomNameInput.value.trim() || 'ห้องคาราโอเกะ');
    window.location.href = `/t/${encodeURIComponent(roomId)}`;
  } catch {
    showToast('สร้างห้องไม่สำเร็จ', 'error');
  } finally {
    btnCreateRoom.disabled = false;
  }
});

joinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = joinCodeInput.value.trim().toUpperCase();
  if (!isValidRoomId(code)) {
    showToast('รหัสห้องไม่ถูกต้อง', 'error');
    joinCodeInput.focus();
    return;
  }
  btnJoinRoom.disabled = true;
  try {
    const user = await ensureSignedIn();
    if (!user) return;
    window.location.href = `/r/${encodeURIComponent(code)}`;
  } catch {
    showToast('เข้าสู่ระบบก่อนเข้าห้อง', 'error');
  } finally {
    btnJoinRoom.disabled = false;
  }
});
