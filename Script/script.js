// =================================================================
// STATE & INITIAL DATA
// CATATAN: ini simulasi front-end. Untuk produksi, validasi voucher,
// deteksi MAC, dan login admin WAJIB dilakukan di server/router.
// =================================================================
const STORAGE_KEY = 'netpulse_vouchers_v2';
const SESSION_KEY = 'netpulse_session_v2';
// Data uji coba dari versi sebelumnya, dibersihkan otomatis
const OLD_KEYS = ['netpulse_vouchers', 'netpulse_session', 'netpulse_last_purchase'];
const DEVICE_MAC = '00:1a:2b:3c:4d:5e';
const MINUTE = 60 * 1000;
const PENDING_KEY = 'netpulse_pending_v1';   // voucher yang baru dibeli di perangkat ini
const DELETED_KEY = 'netpulse_deleted_v1';   // pemberitahuan voucher dihapus yang belum dibaca

let vouchers = [];
let currentSessionCode = null;           // sesi milik PERANGKAT INI saja

window.onload = function() {
    OLD_KEYS.forEach(key => storageSet(key, null));
    loadVouchersFromStorage();
    expireVouchers();
    saveVouchersToStorage();
    renderPackages();
    restoreSession();
    const pending = findVoucher(storageGet(PENDING_KEY));
    if (pending && !pending.usedAt && !currentSessionCode) showPurchase(pending.code);
    else showShopStep('list');
    showDeletedNotice();
    setInterval(tick, 1000);
};

// Sinkron antar tab (mis. admin di tab lain)
window.addEventListener('storage', (e) => {
    if (e.key === DELETED_KEY) return showDeletedNotice();
    if (e.key !== STORAGE_KEY) return;
    loadVouchersFromStorage();
    refreshUI();
    syncSession();
});

// =================================================================
// STORAGE & DATA HANDLING
// =================================================================
function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSet(key, value) {
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
    } catch (e) { /* mode privat / penyimpanan penuh */ }
}

function loadVouchersFromStorage() {
    try {
        const parsed = JSON.parse(storageGet(STORAGE_KEY));
        vouchers = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        vouchers = [];
    }
}

function saveVouchersToStorage() {
    storageSet(STORAGE_KEY, JSON.stringify(vouchers));
    refreshUI();
}

function refreshUI() {
    updateDashboardStats();
    renderVouchersTable();
    renderActiveSessionsTable();
    renderPaymentsTable();
    updateDoneScreen();
}

// =================================================================
// HELPERS
// =================================================================
const findVoucher = (code) => vouchers.find(v => v.code === code);
const remainingMs = (v) => v.usedAt ? v.usedAt + v.durationMinutes * MINUTE - Date.now() : v.durationMinutes * MINUTE;
const isExpired = (v) => Boolean(v.usedAt) && remainingMs(v) <= 0;

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function formatCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const pad = (n) => String(n).padStart(2, '0');
    const days = Math.floor(total / 86400);
    const clock = `${pad(Math.floor(total / 3600) % 24)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
    return days > 0 ? `${days}h ${clock}` : clock;
}

function formatDuration(minutes) {
    if (minutes >= 1440 && minutes % 1440 === 0) return `${minutes / 1440} Hari`;
    if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60} Jam`;
    return `${minutes} Menit`;
}

// IP simulasi yang konsisten per MAC
function demoIp(mac) {
    if (!mac) return '-';
    const sum = mac.split(':').reduce((t, h) => t + parseInt(h, 16), 0);
    return `192.168.1.${100 + (sum % 150)}`;
}

// Status "normal" setelah sesi diputus / kunci dibuka
function idleStatus(v) {
    return isExpired(v) ? 'USED' : 'READY';
}

function expireVouchers() {
    let changed = false;
    vouchers.forEach(v => {
        if ((v.status === 'ACTIVE' || v.status === 'READY') && isExpired(v)) {
            v.status = 'USED';
            changed = true;
        }
    });
    return changed;
}

function tick() {
    if (expireVouchers()) saveVouchersToStorage();
    syncSession();
    // Perbarui hitung mundur di tabel admin tanpa merender ulang tombol
    document.querySelectorAll('[data-countdown]').forEach(el => {
        const v = findVoucher(el.dataset.countdown);
        if (v) el.textContent = formatCountdown(remainingMs(v));
    });
}

// =================================================================
// NAVIGATION & TAB SWITCHING
// =================================================================
function switchRole(role) {
    // Dashboard admin hanya bisa dibuka setelah login
    if (role === 'admin' && !isAdminLoggedIn) {
        toggleMenu(false);
        openAdminLogin();
        return;
    }
    ['user', 'admin'].forEach(r => {
        const btn = document.getElementById(`nav-${r}-btn`);
        if (r === role) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
    document.getElementById('user-portal-view').classList.toggle('hidden', role !== 'user');
    document.getElementById('admin-dashboard-view').classList.toggle('hidden', role !== 'admin');
    toggleMenu(false);
}

function toggleMenu(open) {
    const list = document.getElementById('menu-list');
    const show = open ?? list.classList.contains('hidden');
    list.classList.toggle('hidden', !show);
    document.getElementById('menu-btn').setAttribute('aria-expanded', show);
}

// Tutup menu bila klik di luar atau tekan Esc
document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) toggleMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMenu(false); });

function switchAdminTab(tab) {
    ['vouchers', 'payments', 'devices'].forEach(name => {
        const selected = name === tab;
        const btn = document.getElementById(`tab-${name}-btn`);
        btn.classList.toggle('active', selected);
        btn.classList.toggle('text-slate-500', !selected);
        document.getElementById(`admin-${name}-content`).classList.toggle('hidden', !selected);
    });
}

// =================================================================
// LOGIN ADMIN (ganti username & password di sini)
// Hanya untuk demo: siapa pun bisa membaca file ini di browser.
// =================================================================
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'admin123';
let isAdminLoggedIn = false;   // otomatis logout bila halaman dimuat ulang

// Tombol mata: lihat atau sembunyikan password
function togglePassword(id, btn, show = document.getElementById(id).type === 'password') {
    document.getElementById(id).type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', show);
    const label = id === 'login-code' ? 'kode voucher' : 'password';
    btn.setAttribute('aria-label', `${show ? 'Sembunyikan' : 'Lihat'} ${label}`);
}
function hidePassword(id) {
    togglePassword(id, document.getElementById(id).nextElementSibling, false);
}

function openAdminLogin() {
    document.getElementById('admin-login-modal').classList.remove('hidden');
    document.getElementById('admin-username').focus();
}

function closeAdminLogin() {
    const modal = document.getElementById('admin-login-modal');
    modal.classList.add('hidden');
    modal.querySelector('form').reset();
    hidePassword('admin-password');
    document.getElementById('admin-login-error').textContent = '';
}

function handleAdminLogin(e) {
    e.preventDefault();
    const username = document.getElementById('admin-username').value.trim();
    const password = document.getElementById('admin-password');
    if (username !== ADMIN_USERNAME || password.value !== ADMIN_PASSWORD) {
        document.getElementById('admin-login-error').textContent = 'Username atau password salah.';
        password.value = '';
        password.focus();
        return;
    }
    isAdminLoggedIn = true;
    closeAdminLogin();
    switchRole('admin');
}

function logoutAdmin() {
    isAdminLoggedIn = false;
    closeGenerateVoucherModal();
    closeEditModal();
    closeDeleteModal();
    setRowMode(null);
    switchRole('user');
}

// =================================================================
// PEMBELIAN VOUCHER (ubah harga & durasi di sini)
// Untuk produksi, kode HARUS dibuat di server setelah pembayaran sah.
// =================================================================
const PACKAGES = [
    { name: '3 Jam', minutes: 180, price: 2000 },
    { name: '6 Jam', minutes: 360, price: 3000 },
    { name: '24 Jam', minutes: 1440, price: 5000 },
    { name: '7 Hari', minutes: 10080, price: 30000 },
    { name: '30 Hari', minutes: 43200, price: 60000 }
];
let selectedPackage = 2;

const rupiah = (n) => 'Rp' + n.toLocaleString('id-ID');

function showShopStep(step) {
    // Judul KenzyroNet tidak ditampilkan di halaman registrasi
    document.querySelector('.shop-brand').classList.toggle('hidden', step === 'form');
    hidePassword('login-code');   // kode selalu tertutup lagi saat pindah halaman
    ['list', 'form', 'done', 'login'].forEach(s =>
        document.getElementById(`shop-${s}`).classList.toggle('hidden', s !== step));
    document.getElementById('pending-btn').classList.toggle('hidden', !findVoucher(storageGet(PENDING_KEY)));
}

function handleVoucherLogin(e) {
    e.preventDefault();
    const input = document.getElementById('login-code').value.trim();
    // Kode acak boleh diketik huruf kecil; kode dari password tetap peka huruf besar/kecil
    activateVoucher(findVoucher(input) ? input : input.toUpperCase());
    if (currentSessionCode) { e.target.reset(); showShopStep('list'); }
}

function renderPackages() {
    document.getElementById('package-grid').innerHTML = PACKAGES.map((p, i) =>
        `<button type="button" class="shop-card" aria-pressed="${i === selectedPackage}" onclick="selectPackage(${i})">
            <strong>${p.name}</strong><b>${rupiah(p.price)}</b>
        </button>`).join('');
    const p = PACKAGES[selectedPackage];
    document.getElementById('buy-btn').textContent = `Beli ${p.name} · ${rupiah(p.price)}`;
}

function selectPackage(index) {
    selectedPackage = index;
    renderPackages();
}

function openCheckout() {
    const p = PACKAGES[selectedPackage];
    document.getElementById('checkout-package').textContent = p.name;
    document.getElementById('checkout-price').textContent = rupiah(p.price);
    document.getElementById('close-form-btn').classList.remove('clicked');
    document.getElementById('buy-error').textContent = '';
    // Password hanya untuk paket 7 hari dan 30 hari
    document.getElementById('password-row').classList.toggle('hidden', p.minutes < 10080);
    document.getElementById('buy-password').value = '';
    hidePassword('buy-password');
    showShopStep('form');
    document.getElementById('buy-name').focus();
}

// Tombol X berubah merah sesaat sebelum kembali ke daftar harga
function closeCheckout() {
    document.getElementById('close-form-btn').classList.add('clicked');
    setTimeout(() => showShopStep('list'), 300);
}

function handlePurchase(e) {
    e.preventDefault();
    const name = document.getElementById('buy-name').value.trim();
    if (name.length < 2) {
        document.getElementById('buy-error').textContent = 'Masukkan nama Anda.';
        return;
    }
    const phone = document.getElementById('buy-phone').value.replace(/[\s-]/g, '');
    if (!/^(\+62|62|0)8\d{7,11}$/.test(phone)) {
        document.getElementById('buy-error').textContent = 'Masukkan nomor HP yang benar, contoh 081234567890.';
        return;
    }
    const p = PACKAGES[selectedPackage];
    const password = p.minutes >= 10080 ? document.getElementById('buy-password').value.trim() : '';
    if (password && password.length < 8) {
        document.getElementById('buy-error').textContent = 'Password minimal 8 karakter, atau kosongkan.';
        return;
    }
    if (password && /\s/.test(password)) {
        document.getElementById('buy-error').textContent = 'Password tidak boleh memakai spasi.';
        return;
    }
    if (password && findVoucher(password)) {
        document.getElementById('buy-error').textContent = 'Password sudah dipakai, pilih yang lain.';
        return;
    }
    // Password (paket 7 & 30 hari) menjadi kode voucher; bila kosong, kode dibuat acak
    let code = password;
    while (!code || (!password && findVoucher(code))) code = `NET-${randomCodeSuffix()}`;
    vouchers.unshift({ code, durationMinutes: p.minutes, quota: 'Unlimited', status: 'READY', boundMac: null,
        boundName: name, boundPhone: phone, boundEmail: null, isRandomMac: false, usedAt: null, paid: false, wifiPassword: password || null });
    storageSet(PENDING_KEY, code);
    saveVouchersToStorage();
    e.target.reset();
    showPurchase(code);
}

function showPurchase(code) {
    const v = findVoucher(code);
    const p = PACKAGES.find(x => x.minutes === v.durationMinutes);
    document.getElementById('done-code').textContent = v.code;
    document.getElementById('done-summary').textContent =
        `${p ? p.name + ' · ' + rupiah(p.price) : formatDuration(v.durationMinutes)} · ${v.boundName} · ${v.boundPhone}`;
    showShopStep('done');
    updateDoneScreen();
}

// Voucher dihapus admin: pelanggan kembali ke daftar harga
function returnToPriceList(code) {
    document.getElementById('done-code').textContent = '';
    if (storageGet(PENDING_KEY) === code) storageSet(PENDING_KEY, null);
    const onDone = !document.getElementById('shop-done').classList.contains('hidden');
    if (onDone) showShopStep('list');
    else document.getElementById('pending-btn').classList.add('hidden');
}

// Tombol Hubungkan baru bisa ditekan setelah admin menandai lunas
function updateDoneScreen() {
    const code = document.getElementById('done-code').textContent;
    if (!code) return;
    const v = findVoucher(code);
    if (!v) return returnToPriceList(code);
    const paid = v.paid !== false;
    document.getElementById('done-title').textContent = paid ? 'Pembayaran berhasil' : 'Menunggu pembayaran';
    document.getElementById('connect-btn').disabled = !paid;
}

function connectPurchased() {
    activateVoucher(document.getElementById('done-code').textContent);
}

function activateVoucher(code) {
    hideUserAlert();
    expireVouchers();
    const v = findVoucher(code);
    if (!v) return showUserAlert('Voucher Tidak Ditemukan', 'Silakan hubungi kasir/pengelola.', 'error');
    if (v.status === 'BLOCKED') return showUserAlert('Voucher Terkunci', 'Voucher ini diblokir oleh admin. Silakan hubungi kasir/pengelola.', 'error');
    if (v.status === 'USED') return showUserAlert('Voucher Sudah Habis', 'Masa aktif voucher ini telah berakhir.', 'error');
    if (v.boundMac && v.boundMac !== DEVICE_MAC) return showUserAlert('Voucher Terikat di Perangkat Lain', 'Minta admin melakukan Reset MAC.', 'error');

    if (v.paid === false) return showUserAlert('Belum Dibayar', 'Selesaikan pembayaran ke pengelola terlebih dahulu.', 'warning');

    v.status = 'ACTIVE';
    storageSet(PENDING_KEY, null);
    v.boundMac = DEVICE_MAC;
    if (!v.usedAt) v.usedAt = Date.now();
    currentSessionCode = v.code;
    storageSet(SESSION_KEY, v.code);
    saveVouchersToStorage();
    syncSession();
    showToast('Koneksi Internet Berhasil Diaktifkan!', 'success');
}

// =================================================================
// ACTIVE SESSION & TIMER UI
// =================================================================
function restoreSession() {
    currentSessionCode = storageGet(SESSION_KEY);
    syncSession();
}

// Satu-satunya tempat yang menentukan tampilan sesi pelanggan
function syncSession() {
    const v = currentSessionCode ? findVoucher(currentSessionCode) : null;

    if (currentSessionCode && (!v || v.status !== 'ACTIVE')) {
        endLocalSession();
        if (!v) {
            hideUserAlert();
            showShopStep('list');
            return;
        }
        if (v.status === 'USED') showUserAlert('Sesi Berakhir', 'Masa aktif voucher Anda telah habis.', 'warning');
        else showUserAlert('Koneksi Diputus', 'Sesi Anda diputus oleh admin.', 'warning');
        return;
    }

    const active = Boolean(v);
    document.getElementById('active-session-card').classList.toggle('hidden', !active);
    document.getElementById('portal-flow').classList.toggle('hidden', active);
    if (!active) return;

    document.getElementById('active-code').textContent = v.code;
    document.getElementById('active-quota').textContent = v.quota;
    document.getElementById('active-ip-mac').textContent = `IP: ${demoIp(v.boundMac)} | MAC: ${v.boundMac}`;
    document.getElementById('active-timer').textContent = formatCountdown(remainingMs(v));
}

function endLocalSession() {
    currentSessionCode = null;
    storageSet(SESSION_KEY, null);
    document.getElementById('active-session-card').classList.add('hidden');
    document.getElementById('portal-flow').classList.remove('hidden');
}

function logoutVoucher() {
    const v = findVoucher(currentSessionCode);
    endLocalSession();
    if (v && v.status === 'ACTIVE') {
        v.status = idleStatus(v);
        saveVouchersToStorage();
    }
    showToast('Koneksi diputus. Voucher bisa dipakai lagi di perangkat ini selama waktunya masih ada.', 'info');
}

// =================================================================
// ADMIN DASHBOARD & VOUCHER MANAGEMENT
// =================================================================
function updateDashboardStats() {
    const count = (fn) => vouchers.filter(fn).length;
    const online = count(v => v.status === 'ACTIVE');
    document.getElementById('stat-total').textContent = vouchers.length;
    document.getElementById('stat-active').textContent = count(v => v.status === 'ACTIVE');
    document.getElementById('stat-used').textContent = count(v => v.usedAt);
    document.getElementById('stat-expired').textContent = count(isExpired);
    document.getElementById('stat-online').textContent = online;
    document.getElementById('active-session-count-badge').textContent = `${online} Online`;
}

const STATUS_BADGES = {
    READY: ['bg-blue-100 text-blue-800', 'Ready'],
    ACTIVE: ['bg-emerald-100 text-emerald-800', 'Aktif'],
    USED: ['bg-slate-100 text-slate-600', 'Habis'],
    BLOCKED: ['bg-red-100 text-red-800', 'Terkunci']
};

function actionButton(action, code, color, label, title) {
    return `<button type="button" data-action="${action}" data-code="${escapeHtml(code)}" title="${title}" aria-label="${title}" class="px-2.5 py-1.5 bg-${color}-50 hover:bg-${color}-100 text-${color}-700 rounded-lg text-xs font-semibold border border-${color}-200 transition-all whitespace-nowrap">${label}</button>`;
}

// Tombol di kolom aksi mengikuti mode: biasa, hapus, atau edit
let rowMode = null;

function rowActions(v) {
    if (rowMode === 'edit') return actionButton('edit', v.code, 'blue', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>', 'Edit voucher ini');
    return actionButton('reset', v.code, 'amber', '<i class="fa-solid fa-arrows-rotate mr-1"></i>Reset MAC', 'Reset binding MAC / pindah HP') + (v.status === 'BLOCKED'
        ? actionButton('unblock', v.code, 'emerald', 'Buka Kunci', 'Buka kunci voucher')
        : actionButton('block', v.code, 'red', '<i class="fa-solid fa-ban"></i>', 'Blokir voucher'));
}

// Klik ikon yang sama sekali lagi untuk kembali ke mode biasa
function toggleRowMode(mode) {
    setRowMode(rowMode === mode ? null : mode);
    if (rowMode) switchAdminTab('vouchers');
}

function setRowMode(mode) {
    rowMode = mode;
    ['edit'].forEach(m => document.getElementById(`mode-${m}-btn`).setAttribute('aria-pressed', m === mode));
    renderVouchersTable();
}

function openDeleteModal() {
    setRowMode(null);
    document.getElementById('delete-list').innerHTML = vouchers.map(v => `<label class="delete-item">
            <input type="radio" name="delete-code" value="${escapeHtml(v.code)}" required>
            <span><strong class="font-mono">${escapeHtml(v.code)}</strong>
            <span class="text-xs text-slate-500 block">${formatDuration(v.durationMinutes)} · ${(STATUS_BADGES[v.status] || STATUS_BADGES.READY)[1]}${v.boundName ? ' · ' + escapeHtml(v.boundName) : ''}</span></span>
        </label>`).join('') || '<p class="text-sm text-slate-500">Belum ada voucher.</p>';
    document.getElementById('delete-submit').classList.toggle('hidden', vouchers.length === 0);
    document.getElementById('delete-voucher-modal').classList.remove('hidden');
}

function closeDeleteModal() {
    document.getElementById('delete-voucher-modal').classList.add('hidden');
}

function handleDeleteVoucher(e) {
    e.preventDefault();
    const code = new FormData(e.target).get('delete-code');
    if (!code || !confirm(`Hapus voucher ${code}? Tindakan ini tidak bisa dibatalkan.`)) return;
    const deleted = findVoucher(code);
    // Hanya voucher milik pelanggan (dibeli atau pernah dipakai login) yang diberi pemberitahuan
    if (deleted && (deleted.boundName || deleted.boundMac === DEVICE_MAC || deleted.usedAt)) {
        storageSet(DELETED_KEY, formatDuration(deleted.durationMinutes));
    }
    vouchers = vouchers.filter(v => v.code !== code);
    closeDeleteModal();
    showDeletedNotice();
    commitAdminChange(`Voucher ${code} dihapus.`, 'success');
}

let editingCode = null;

function openEditModal(code) {
    const v = findVoucher(code);
    if (!v) return;
    editingCode = code;
    document.getElementById('edit-title').textContent = `Edit ${code}`;
    document.getElementById('edit-name').value = v.boundName || '';
    document.getElementById('edit-phone').value = v.boundPhone || '';
    const select = document.getElementById('edit-duration');
    select.innerHTML = PACKAGES.map(p => `<option value="${p.minutes}">${p.name} - ${rupiah(p.price)}</option>`).join('');
    select.value = v.durationMinutes;
    document.getElementById('edit-voucher-modal').classList.remove('hidden');
}

function closeEditModal() {
    document.getElementById('edit-voucher-modal').classList.add('hidden');
}

function handleEditVoucher(e) {
    e.preventDefault();
    const v = findVoucher(editingCode);
    closeEditModal();
    if (!v) return;
    v.boundName = document.getElementById('edit-name').value.trim() || null;
    v.boundPhone = document.getElementById('edit-phone').value.trim() || null;
    v.durationMinutes = Number(document.getElementById('edit-duration').value) || v.durationMinutes;
    if (v.status === 'USED' && !isExpired(v)) v.status = 'READY';
    expireVouchers();
    commitAdminChange(`Voucher ${v.code} diperbarui.`, 'success');
}

function renderVouchersTable() {
    const tbody = document.getElementById('vouchers-tbody');
    const keyword = document.getElementById('voucher-search').value.trim().toLowerCase();
    const status = document.getElementById('voucher-filter-status').value;

    const filtered = vouchers.filter(v =>
        (status === 'ALL' || v.status === status) &&
        [v.code, v.boundName, v.boundPhone, v.boundEmail, v.boundMac].some(x => (x || '').toLowerCase().includes(keyword)));

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="p-6 text-center text-slate-400 font-medium">Tidak ada data voucher yang cocok.</td></tr>';
        return;
    }

    tbody.innerHTML = filtered.map(v => {
        const [badgeClass, badgeText] = v.paid === false && v.status === 'READY'
            ? ['bg-amber-50 text-amber-700', 'Belum bayar']
            : STATUS_BADGES[v.status] || STATUS_BADGES.READY;
        let bound = v.boundMac
            ? `<div class="font-mono text-xs font-semibold text-slate-700"><i class="fa-solid fa-laptop mr-1 text-slate-400"></i>${escapeHtml(v.boundMac)}</div>`
            : '<span class="text-slate-400 italic">Belum terikat</span>';
        if (v.boundEmail) bound += `<div class="text-xs text-indigo-600"><i class="fa-solid fa-envelope mr-1"></i>${escapeHtml(v.boundEmail)}</div>`;

        const randomTag = v.isRandomMac
            ? '<span class="inline-flex items-center text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded text-[11px] font-semibold"><i class="fa-solid fa-triangle-exclamation mr-1"></i> Ya (MAC Acak)</span>'
            : '<span class="text-slate-400 text-xs">Tidak</span>';

        return `<tr class="hover:bg-slate-50 transition-colors">
            <td class="p-3.5 font-mono font-bold text-slate-900 whitespace-nowrap">${escapeHtml(v.code)}</td>
            <td class="p-3.5 text-xs">
                <div class="font-semibold text-slate-800">${formatDuration(v.durationMinutes)}</div>
                <div class="text-slate-400">${escapeHtml(v.quota)}</div>
            </td>
            <td class="p-3.5"><span class="${badgeClass} text-xs px-2.5 py-1 rounded-full font-semibold">${badgeText}</span></td>
            <td class="p-3.5 text-xs font-semibold">${escapeHtml(v.boundName || '-')}</td>
            <td class="p-3.5 text-xs whitespace-nowrap">${escapeHtml(v.boundPhone || '-')}</td>
            <td class="p-3.5">${bound}</td>
            <td class="p-3.5">${randomTag}</td>
            <td class="p-3.5 text-right space-x-1 whitespace-nowrap">${rowActions(v)}</td>
        </tr>`;
    }).join('');
}

// Hanya pembelian pelanggan (voucher buatan admin tidak punya data paid)
function renderPaymentsTable() {
    const orders = vouchers.filter(v => typeof v.paid === 'boolean')
        .sort((a, b) => Number(a.paid) - Number(b.paid));
    document.getElementById('payments-tbody').innerHTML = orders.map(v => {
        const p = PACKAGES.find(x => x.minutes === v.durationMinutes);
        return `<tr>
            <td class="p-3.5 text-xs font-semibold">${escapeHtml(v.boundName || '-')}</td>
            <td class="p-3.5 text-xs whitespace-nowrap">${escapeHtml(v.boundPhone || '-')}</td>
            <td class="p-3.5 text-xs font-mono font-bold whitespace-nowrap">${escapeHtml(v.code)}</td>
            <td class="p-3.5 text-xs whitespace-nowrap">${formatDuration(v.durationMinutes)}</td>
            <td class="p-3.5 text-xs font-semibold">${p ? rupiah(p.price) : '-'}</td>
            <td class="p-3.5"><span class="${v.paid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-50 text-amber-700'} text-xs px-2.5 py-1 rounded-full font-semibold whitespace-nowrap">${v.paid ? 'Sudah bayar' : 'Belum bayar'}</span></td>
            <td class="p-3.5 text-right">${v.paid ? '' : actionButton('pay', v.code, 'emerald', 'Tandai Lunas', 'Tandai sudah dibayar')}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="7" class="p-6 text-center text-slate-400">Belum ada pembelian.</td></tr>';
}

function markPaid(code) {
    const v = findVoucher(code);
    if (!v || !confirm(`Pembayaran voucher ${code} sudah diterima?`)) return;
    v.paid = true;
    commitAdminChange(`Voucher ${code} ditandai lunas.`, 'success');
}

function renderActiveSessionsTable() {
    const tbody = document.getElementById('devices-tbody');
    const active = vouchers.filter(v => v.status === 'ACTIVE');

    if (active.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="p-6 text-center text-slate-400 font-medium">Tidak ada perangkat yang terhubung saat ini.</td></tr>';
        return;
    }

    tbody.innerHTML = active.map(v => `<tr class="hover:bg-slate-50 transition-colors">
            <td class="p-3.5">
                <div class="font-semibold text-slate-900 text-xs">${v.boundMac === DEVICE_MAC ? 'Perangkat ini' : 'Perangkat pelanggan'}</div>
                <div class="text-[11px] font-mono text-slate-400">${demoIp(v.boundMac)}</div>
            </td>
            <td class="p-3.5 font-mono text-xs font-bold text-slate-700">${escapeHtml(v.boundMac || 'N/A')}</td>
            <td class="p-3.5 font-mono font-bold text-blue-600 whitespace-nowrap">${escapeHtml(v.code)}</td>
            <td class="p-3.5 text-xs text-slate-500">${v.usedAt ? new Date(v.usedAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'}</td>
            <td class="p-3.5 text-xs font-mono font-bold text-emerald-600" data-countdown="${escapeHtml(v.code)}">${formatCountdown(remainingMs(v))}</td>
            <td class="p-3.5 text-right">
                ${actionButton('kick', v.code, 'red', '<i class="fa-solid fa-plug-circle-xmark mr-1"></i>Putuskan', 'Putuskan perangkat')}
            </td>
        </tr>`).join('');
}

// Satu listener untuk semua tombol aksi (tanpa menyisipkan kode ke onclick)
document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const actions = {
        reset: resetVoucherBinding,
        block: (code) => toggleBlockVoucher(code, true),
        unblock: (code) => toggleBlockVoucher(code, false),
        kick: kickDevice,
        pay: markPaid,
        edit: openEditModal
    };
    actions[btn.dataset.action](btn.dataset.code);
});

function commitAdminChange(message, type) {
    saveVouchersToStorage();
    syncSession();
    showToast(message, type);
}

function resetVoucherBinding(code) {
    const v = findVoucher(code);
    if (!v || !confirm(`Reset binding perangkat untuk voucher ${code}?`)) return;
    v.boundMac = null;
    v.isRandomMac = false;
    if (v.status === 'ACTIVE') v.status = idleStatus(v);
    commitAdminChange(`Binding voucher ${code} di-reset. Sisa waktu tetap berjalan.`, 'success');
}

function toggleBlockVoucher(code, block) {
    const v = findVoucher(code);
    if (!v || (block && !confirm(`Blokir voucher ${code}?`))) return;
    v.status = block ? 'BLOCKED' : idleStatus(v);
    commitAdminChange(`Voucher ${code} ${block ? 'diblokir' : 'dibuka kuncinya'}.`, 'info');
}

// Kick hanya memutus sesi; untuk melarang login lagi, gunakan Blokir
function kickDevice(code) {
    const v = findVoucher(code);
    if (!v || !confirm(`Putuskan perangkat dengan voucher ${code}?`)) return;
    v.status = idleStatus(v);
    commitAdminChange(`Perangkat dengan voucher ${code} diputuskan.`, 'warning');
}

// =================================================================
// GENERATE VOUCHER
// =================================================================
function openGenerateVoucherModal() {
    document.getElementById('generate-voucher-modal').classList.remove('hidden');
    document.getElementById('gen-prefix').focus();
}
function closeGenerateVoucherModal() {
    document.getElementById('generate-voucher-modal').classList.add('hidden');
}

// Tanpa huruf/angka yang mirip (0/O, 1/I/L) dan sulit ditebak
function randomCodeSuffix(length = 6) {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return Array.from(bytes, b => chars[b % chars.length]).join('');
}

function handleGenerateVoucher(e) {
    e.preventDefault();
    const prefix = document.getElementById('gen-prefix').value.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'NET';
    const durationMinutes = parseInt(document.getElementById('gen-duration').value, 10);
    const quota = 'Unlimited';
    const count = Math.min(20, Math.max(1, parseInt(document.getElementById('gen-count').value, 10) || 1));

    for (let i = 0; i < count; i++) {
        let code;
        do { code = `${prefix}-${randomCodeSuffix()}`; } while (findVoucher(code));
        vouchers.unshift({ code, durationMinutes, quota, status: 'READY', boundMac: null,
            boundPhone: null, boundEmail: null, isRandomMac: false, usedAt: null });
    }

    saveVouchersToStorage();
    closeGenerateVoucherModal();
    e.target.reset();
    showToast(`${count} voucher baru berhasil di-generate!`, 'success');
}

// Pop-up ini berada di tampilan pelanggan, jadi tidak terlihat di dashboard admin
function showDeletedNotice() {
    const duration = storageGet(DELETED_KEY);
    document.getElementById('deleted-notice').classList.toggle('hidden', !duration);
    if (!duration) return;
    document.getElementById('deleted-desc').textContent =
        `Voucher ${duration} Anda telah dihapus oleh admin. Silakan hubungi pengelola.`;
}

function closeDeletedNotice() {
    storageSet(DELETED_KEY, null);
    showDeletedNotice();
}

// =================================================================
// PESAN UNTUK PELANGGAN
// =================================================================
function showUserAlert(title, desc, type) {
    const styles = {
        error: ['bg-red-50 border-red-200 text-red-800', 'fa-circle-exclamation text-red-600'],
        warning: ['bg-amber-50 border-amber-200 text-amber-800', 'fa-triangle-exclamation text-amber-600'],
        success: ['bg-emerald-50 border-emerald-200 text-emerald-800', 'fa-circle-check text-emerald-600']
    };
    const [boxClass, iconClass] = styles[type] || styles.success;
    document.getElementById('user-alert-box').className = `mb-4 p-4 rounded-2xl text-sm border flex items-start space-x-3 ${boxClass}`;
    document.getElementById('user-alert-icon').className = `fa-solid ${iconClass} text-lg mt-0.5 shrink-0`;
    document.getElementById('user-alert-title').textContent = title;

    const descEl = document.getElementById('user-alert-desc');
    descEl.textContent = desc;
}

function hideUserAlert() {
    document.getElementById('user-alert-box').classList.add('hidden');
}

// Tutup modal dengan Esc atau klik area gelap
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeGenerateVoucherModal();
    closeAdminLogin();
    closeEditModal();
    closeDeleteModal();
});
['generate-voucher-modal'].forEach(id => {
    document.getElementById(id).addEventListener('click', (e) => {
        if (e.target.id === id) e.target.classList.add('hidden');
    });
});

// TOAST NOTIFICATION UTILITY
function showToast(message, type = 'info') {
    const styles = {
        success: ['bg-emerald-600', 'fa-circle-check'],
        warning: ['bg-amber-600', 'fa-triangle-exclamation'],
        info: ['bg-slate-900', 'fa-circle-info']
    };
    const [bg, icon] = styles[type] || styles.info;
    const toast = document.createElement('div');
    toast.setAttribute('role', 'status');
    toast.className = `pointer-events-auto flex items-center space-x-3 px-4 py-3 rounded-2xl shadow-xl transition-all duration-300 max-w-xs text-xs font-medium text-white ${bg}`;
    toast.innerHTML = `<i class="fa-solid ${icon} text-base"></i><span></span>`;
    toast.querySelector('span').textContent = message;
    document.getElementById('toast-container').appendChild(toast);

    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-4');
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}