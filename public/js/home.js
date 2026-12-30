import {
  watchAuthState,
  signInWithGoogle,
  signOutUser,
  createRoom,
  listMyRooms,
  isValidRoomId,
} from './firebase-client.js';

const userBadge = document.getElementById('user-badge');
const btnAuthToggle = document.getElementById('btn-auth-toggle');
const authFallback = document.getElementById('auth-fallback');
const roomNameInput = document.getElementById('room-name-input');
const btnCreateRoom = document.getElementById('btn-create-room');
const joinCodeInput = document.getElementById('join-code-input');
const btnJoinRoom = document.getElementById('btn-join-room');
const myRoomsSection = document.getElementById('my-rooms-section');
const myRoomsList = document.getElementById('my-rooms-list');
const toastEl = document.getElementById('toast');

let currentUser = null;
let toastTimer = null;

function showToast(text, level = 'info') {
  toastEl.textContent = text;
  toastEl.className = `toast-banner show ${level}`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

async function ensureSignedIn() {
  if (currentUser) return currentUser;
  const user = await signInWithGoogle(authFallback);
  currentUser = user;
  return user;
}

async function loadRecentRooms(user) {
  myRoomsList.innerHTML = '';
  try {
    const rooms = await listMyRooms(user);
    if (rooms.length === 0) {
      myRoomsSection.classList.add('hidden');
      return;
    }
    myRoomsSection.classList.remove('hidden');
    for (const room of rooms.slice(0, 6)) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.05);border:1px solid var(--border);flex-wrap:wrap';

      const info = document.createElement('div');
      const title = document.createElement('div');
      title.style.fontWeight = '700';
      title.textContent = room.name || room.roomId;
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:0.8rem;color:var(--text-muted)';
      sub.textContent = `รหัสห้อง: ${room.roomId}`;
      info.append(title, sub);

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:8px';
      const tvLink = document.createElement('a');
      tvLink.href = `/tv?room=${encodeURIComponent(room.roomId)}`;
      tvLink.className = 'btn btn-primary';
      tvLink.style.cssText = 'padding:6px 12px;font-size:0.84rem';
      tvLink.textContent = 'เปิดจอทีวี';

      const remoteLink = document.createElement('a');
      remoteLink.href = `/remote?room=${encodeURIComponent(room.roomId)}`;
      remoteLink.className = 'btn btn-ghost';
      remoteLink.style.cssText = 'padding:6px 12px;font-size:0.84rem';
      remoteLink.textContent = 'รีโมท';

      actions.append(tvLink, remoteLink);
      row.append(info, actions);
      myRoomsList.appendChild(row);
    }
  } catch (err) {
    showToast('โหลดรายการห้องไม่สำเร็จ', 'error');
  }
}

watchAuthState((user) => {
  currentUser = user;
  if (user) {
    userBadge.textContent = `👤 ${user.displayName || user.email}`;
    userBadge.classList.remove('hidden');
    btnAuthToggle.textContent = 'ออกจากระบบ';
    authFallback.classList.add('hidden');
    loadRecentRooms(user);
  } else {
    userBadge.classList.add('hidden');
    btnAuthToggle.textContent = 'เข้าสู่ระบบด้วย Google';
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
    showToast('ไม่สามารถเข้าสู่ระบบได้ ลองเปิดในเบราว์เซอร์โดยตรง', 'error');
  }
});

btnCreateRoom.addEventListener('click', async () => {
  btnCreateRoom.disabled = true;
  try {
    const user = await ensureSignedIn();
    if (!user) return;
    const roomId = await createRoom(user, roomNameInput.value.trim() || 'ห้องคาราโอเกะ');
    window.location.href = `/tv?room=${encodeURIComponent(roomId)}`;
  } catch (err) {
    showToast('สร้างห้องไม่สำเร็จ กรุณาลองใหม่', 'error');
  } finally {
    btnCreateRoom.disabled = false;
  }
});

btnJoinRoom.addEventListener('click', async () => {
  const code = joinCodeInput.value.trim().toUpperCase();
  if (!isValidRoomId(code)) {
    showToast('กรุณากรอกรหัสห้องให้ถูกต้อง (เช่น K-AB12CD)', 'error');
    joinCodeInput.focus();
    return;
  }
  btnJoinRoom.disabled = true;
  try {
    const user = await ensureSignedIn();
    if (!user) return;
    window.location.href = `/remote?room=${encodeURIComponent(code)}`;
  } catch {
    showToast('กรุณาเข้าสู่ระบบด้วย Google ก่อนเข้าห้อง', 'error');
  } finally {
    btnJoinRoom.disabled = false;
  }
});
