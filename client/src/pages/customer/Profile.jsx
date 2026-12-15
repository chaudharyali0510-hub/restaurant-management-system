import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';

const fmtRs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;
const emptyAddr = { label: 'Home', address: '', phone: '', isDefault: false };

const STATUS_LABEL = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export default function Profile() {
  const { user, updateUser, clearLocalSession } = useAuth();
  const nav = useNavigate();

  const isStaff = Boolean(user && user.role !== 'customer');
  const [tab, setTab] = useState(isStaff ? 'security' : 'orders'); // orders | addresses | security | account
  const [profile, setProfile] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Profile info form
  const [infoForm, setInfoForm] = useState({ name: '', phone: '' });
  const [savingInfo, setSavingInfo] = useState(false);

  // Saved addresses state
  const [addrForm, setAddrForm] = useState(emptyAddr);
  const [editingAddrId, setEditingAddrId] = useState(null);
  const [savingAddr, setSavingAddr] = useState(false);

  // Password change & forgot-password reset state
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [savingPw, setSavingPw] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [resetForm, setResetForm] = useState({ code: '', newPassword: '' });
  const [devCodeHint, setDevCodeHint] = useState('');
  const [resetStep, setResetStep] = useState(1); // 1 = request code, 2 = enter code + new password

  // Deactivate / Delete state
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [dangerBusy, setDangerBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [p, o] = await Promise.all([api('/profile'), api('/profile/orders')]);
      setProfile(p);
      setOrders(o || []);
      setInfoForm({ name: p.name || '', phone: p.phone || '' });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const socket = getSocket();
    const refreshOrders = () => api('/profile/orders').then((o) => setOrders(o || [])).catch(() => {});
    socket.on('orders:changed', refreshOrders);
    return () => socket.off('orders:changed', refreshOrders);
  }, [loadAll]);

  const flashSuccess = (msg) => {
    setError('');
    setSuccess(msg);
    setTimeout(() => setSuccess(''), 5000);
  };

  // Save Name & Phone
  const saveProfileInfo = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSavingInfo(true);
    try {
      const updated = await api('/profile', { method: 'PUT', body: infoForm });
      setProfile(updated);
      updateUser(updated);
      flashSuccess('Profile details updated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingInfo(false);
    }
  };

  // Saved Addresses CRUD
  const saveAddress = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSavingAddr(true);
    try {
      const addresses = await api(
        editingAddrId ? `/profile/addresses/${editingAddrId}` : '/profile/addresses',
        { method: editingAddrId ? 'PUT' : 'POST', body: addrForm }
      );
      setProfile((p) => ({ ...p, savedAddresses: addresses }));
      setAddrForm(emptyAddr);
      setEditingAddrId(null);
      flashSuccess(editingAddrId ? 'Address updated.' : 'Address saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingAddr(false);
    }
  };

  const setDefaultAddress = async (addrId) => {
    setError('');
    try {
      const addresses = await api(`/profile/addresses/${addrId}`, { method: 'PUT', body: { isDefault: true } });
      setProfile((p) => ({ ...p, savedAddresses: addresses }));
      flashSuccess('Default address updated.');
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteAddress = async (addrId) => {
    if (!window.confirm('Remove this saved address?')) return;
    setError('');
    try {
      const addresses = await api(`/profile/addresses/${addrId}`, { method: 'DELETE' });
      setProfile((p) => ({ ...p, savedAddresses: addresses }));
      if (editingAddrId === addrId) {
        setEditingAddrId(null);
        setAddrForm(emptyAddr);
      }
      flashSuccess('Address removed.');
    } catch (err) {
      setError(err.message);
    }
  };

  // Change / Set Password
  const changePassword = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSavingPw(true);
    try {
      const res = await api('/profile/change-password', {
        method: 'POST',
        body: {
          ...(profile?.hasPassword && { currentPassword: pwForm.currentPassword }),
          newPassword: pwForm.newPassword,
        },
      });
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setProfile((p) => ({ ...p, hasPassword: true }));
      flashSuccess(res.message || 'Password updated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingPw(false);
    }
  };

  // Forgot password from Profile Security tab
  const requestResetCode = async () => {
    if (!profile?.email) return;
    setError('');
    setSavingPw(true);
    try {
      const res = await api('/auth/forgot-password', { method: 'POST', body: { email: profile.email } });
      setDevCodeHint(res.devResetCode || '');
      setResetStep(2);
      flashSuccess(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingPw(false);
    }
  };

  const completeReset = async (e) => {
    e.preventDefault();
    setError('');
    setSavingPw(true);
    try {
      const res = await api('/auth/reset-password', {
        method: 'POST',
        body: { email: profile.email, code: resetForm.code, newPassword: resetForm.newPassword },
      });
      setShowForgot(false);
      setResetStep(1);
      setResetForm({ code: '', newPassword: '' });
      setDevCodeHint('');
      clearLocalSession();
      nav('/login', { state: { message: res.message }, replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingPw(false);
    }
  };

  // Deactivate Account (keeps Customer & Order data in Admin)
  const deactivateAccount = async () => {
    if (
      !window.confirm(
        'Deactivate your account? You will be logged out and unable to sign in, while your past orders and customer record remain preserved in restaurant records.'
      )
    ) {
      return;
    }
    setError('');
    setDangerBusy(true);
    try {
      const res = await api('/profile/deactivate', { method: 'POST' });
      clearLocalSession();
      nav('/login', { state: { message: res.message }, replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setDangerBusy(false);
    }
  };

  // Permanent Delete Account
  const deleteAccount = async (e) => {
    e.preventDefault();
    setError('');
    setDangerBusy(true);
    try {
      const res = await api('/profile', {
        method: 'DELETE',
        body: {
          confirm: deleteConfirm,
          ...(profile?.hasPassword && { password: deletePassword }),
        },
      });
      clearLocalSession();
      nav('/login', { state: { message: res.message }, replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setDangerBusy(false);
    }
  };

  const addresses = profile?.savedAddresses || [];
  const initials = String(user?.name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="prof-root">
      <div className="prof-header">
        <div className="prof-identity">
          <div className="prof-avatar">{initials}</div>
          <div>
            <h1 className="prof-title">{profile?.name || user?.name}</h1>
            <p className="prof-sub">
              {profile?.email || user?.email}
              {profile?.authProvider === 'google' && <span className="prof-pill">Google Account</span>}
            </p>
          </div>
        </div>
        <Link to={isStaff ? '/staff' : '/'} className="btn-outline">
          {isStaff ? '← Back to Dashboard' : '← Back to Menu'}
        </Link>
      </div>

      <div className="prof-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'orders'} className={tab === 'orders' ? 'prof-tab active' : 'prof-tab'} onClick={() => setTab('orders')}>
          Order History ({orders.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'addresses'} className={tab === 'addresses' ? 'prof-tab active' : 'prof-tab'} onClick={() => setTab('addresses')}>
          Saved Addresses ({addresses.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'security'} className={tab === 'security' ? 'prof-tab active' : 'prof-tab'} onClick={() => setTab('security')}>
          Profile &amp; Password
        </button>
        {user?.role !== 'admin' && (
          <button type="button" role="tab" aria-selected={tab === 'account'} className={tab === 'account' ? 'prof-tab active danger-tab' : 'prof-tab'} onClick={() => setTab('account')}>
            Deactivate / Delete
          </button>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {success && <div className="prof-success">{success}</div>}

      {loading ? (
        <div className="panel"><p className="muted">Loading your profile...</p></div>
      ) : (
        <>
          {/* TAB 1: ORDER HISTORY */}
          {tab === 'orders' && (
            <div className="prof-section">
              {orders.length === 0 ? (
                <div className="panel prof-empty">
                  <h3>No orders yet</h3>
                  <p className="muted">Once you place an order, you'll be able to review and track all your past orders here.</p>
                  <Link to="/" className="prof-cta">Browse Menu</Link>
                </div>
              ) : (
                <div className="prof-orders-list">
                  {orders.map((o) => (
                    <div className="panel prof-order-card" key={o._id}>
                      <div className="prof-order-top">
                        <div>
                          <strong className="prof-order-ref">{o.reference}</strong>
                          <span className={`prof-status prof-status-${o.status}`}>
                            {STATUS_LABEL[o.status] || o.status}
                          </span>
                          <div className="muted" style={{ fontSize: '0.82rem', marginTop: 3 }}>
                            {new Date(o.createdAt).toLocaleString()} · <span style={{ textTransform: 'capitalize' }}>{o.orderType}</span>
                            {o.payment?.method && o.payment.method !== 'unpaid' && ` · ${o.payment.method.toUpperCase()}`}
                          </div>
                        </div>
                        <div className="prof-order-right">
                          <strong className="prof-order-total">{fmtRs(o.total)}</strong>
                          <Link to={`/track/${encodeURIComponent(o.reference)}`} className="prof-track-link">
                            Track Order →
                          </Link>
                        </div>
                      </div>
                      <ul className="prof-order-items">
                        {(o.items || []).map((item, idx) => (
                          <li key={idx}>
                            <span>
                              {item.quantity} × {item.name}
                              {item.portion ? ` (${item.portion})` : ''}
                              {item.addons?.length > 0 ? ` + ${item.addons.join(', ')}` : ''}
                            </span>
                            <span>{fmtRs((item.price || 0) * item.quantity)}</span>
                          </li>
                        ))}
                      </ul>
                      {o.customer?.address && (
                        <div className="muted" style={{ fontSize: '0.8rem', marginTop: 8 }}>
                          Delivered to: {o.customer.address}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SAVED ADDRESSES */}
          {tab === 'addresses' && (
            <div className="prof-two-col">
              <div className="panel">
                <h3>{editingAddrId ? 'Edit Saved Address' : 'Add New Address'}</h3>
                <form onSubmit={saveAddress}>
                  <label>
                    Label
                    <select value={addrForm.label} onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })}>
                      <option value="Home">Home</option>
                      <option value="Office">Office</option>
                      <option value="Family">Family</option>
                      <option value="Other">Other</option>
                    </select>
                  </label>
                  <label>
                    Full Delivery Address
                    <textarea
                      required
                      rows={3}
                      placeholder="House / Flat #, Street, Block, Area, City"
                      value={addrForm.address}
                      onChange={(e) => setAddrForm({ ...addrForm, address: e.target.value })}
                    />
                  </label>
                  <label>
                    Contact Phone (optional)
                    <input
                      placeholder="+923001234567"
                      value={addrForm.phone}
                      onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })}
                    />
                  </label>
                  <label className="prof-check-row">
                    <input
                      type="checkbox"
                      checked={addrForm.isDefault}
                      onChange={(e) => setAddrForm({ ...addrForm, isDefault: e.target.checked })}
                    />
                    <span>Set as my default delivery address</span>
                  </label>
                  <div className="row" style={{ gap: 8, marginTop: 10 }}>
                    <button disabled={savingAddr}>
                      {savingAddr ? 'Saving...' : editingAddrId ? 'Update Address' : 'Save Address'}
                    </button>
                    {editingAddrId && (
                      <button type="button" className="btn-outline" onClick={() => { setEditingAddrId(null); setAddrForm(emptyAddr); }}>
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </div>

              <div className="panel">
                <h3>Your Saved Addresses</h3>
                {addresses.length === 0 ? (
                  <p className="muted">No saved addresses yet. Add one on the left for faster 1-tap checkout.</p>
                ) : (
                  <div className="prof-addr-list">
                    {addresses.map((a) => (
                      <div className={`prof-addr-card ${a.isDefault ? 'default' : ''}`} key={a._id}>
                        <div className="prof-addr-head">
                          <strong>{a.label || 'Address'}</strong>
                          {a.isDefault && <span className="prof-pill green">Default</span>}
                        </div>
                        <p className="prof-addr-text">{a.address}</p>
                        {a.phone && <p className="muted" style={{ fontSize: '0.82rem', margin: '2px 0 8px' }}>{a.phone}</p>}
                        <div className="row" style={{ gap: 8 }}>
                          {!a.isDefault && (
                            <button type="button" className="sm" onClick={() => setDefaultAddress(a._id)}>Set Default</button>
                          )}
                          <button
                            type="button"
                            className="sm"
                            onClick={() => {
                              setEditingAddrId(a._id);
                              setAddrForm({ label: a.label || 'Home', address: a.address, phone: a.phone || '', isDefault: Boolean(a.isDefault) });
                            }}
                          >
                            Edit
                          </button>
                          <button type="button" className="sm danger" onClick={() => deleteAddress(a._id)}>Delete</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: PROFILE & PASSWORD */}
          {tab === 'security' && (
            <div className="prof-two-col">
              <div className="panel">
                <h3>Personal Details</h3>
                <form onSubmit={saveProfileInfo}>
                  <label>
                    Full Name
                    <input required value={infoForm.name} onChange={(e) => setInfoForm({ ...infoForm, name: e.target.value })} />
                  </label>
                  <label>
                    Email
                    <input value={profile?.email || ''} disabled />
                  </label>
                  <label>
                    Phone Number
                    <input
                      placeholder="+923001234567"
                      value={infoForm.phone}
                      onChange={(e) => setInfoForm({ ...infoForm, phone: e.target.value })}
                    />
                  </label>
                  <button disabled={savingInfo}>{savingInfo ? 'Saving...' : 'Save Details'}</button>
                </form>
              </div>

              <div className="panel">
                <h3>{profile?.hasPassword ? 'Change Password' : 'Set a Password'}</h3>
                {!profile?.hasPassword && (
                  <p className="muted" style={{ fontSize: '0.86rem' }}>
                    You signed in with Google. Setting a password lets you also sign in with email &amp; password anytime.
                  </p>
                )}

                {!showForgot ? (
                  <form onSubmit={changePassword}>
                    {profile?.hasPassword && (
                      <label>
                        Current Password
                        <input
                          type="password"
                          required
                          value={pwForm.currentPassword}
                          onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                        />
                      </label>
                    )}
                    <label>
                      New Password (min 8 characters)
                      <input
                        type="password"
                        required
                        minLength={8}
                        maxLength={72}
                        value={pwForm.newPassword}
                        onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                      />
                    </label>
                    <label>
                      Confirm New Password
                      <input
                        type="password"
                        required
                        minLength={8}
                        maxLength={72}
                        value={pwForm.confirmPassword}
                        onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                      />
                    </label>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                      <button disabled={savingPw}>{savingPw ? 'Updating...' : profile?.hasPassword ? 'Update Password' : 'Set Password'}</button>
                      {profile?.hasPassword && (
                        <button type="button" className="mm-link-btn" onClick={() => { setShowForgot(true); setResetStep(1); }}>
                          Forgot current password?
                        </button>
                      )}
                    </div>
                  </form>
                ) : (
                  <div>
                    <p className="muted" style={{ fontSize: '0.86rem' }}>
                      Reset password for <strong>{profile?.email}</strong> using a one-time 6-digit code.
                    </p>
                    {resetStep === 1 ? (
                      <div className="row" style={{ gap: 8 }}>
                        <button type="button" disabled={savingPw} onClick={requestResetCode}>
                          {savingPw ? 'Sending...' : 'Send 6-Digit Reset Code'}
                        </button>
                        <button type="button" className="btn-outline" onClick={() => setShowForgot(false)}>Back</button>
                      </div>
                    ) : (
                      <form onSubmit={completeReset}>
                        {devCodeHint && (
                          <div className="prof-dev-hint">
                            Local dev reset code: <strong>{devCodeHint}</strong>
                          </div>
                        )}
                        <label>
                          6-Digit Code
                          <input
                            required
                            maxLength={6}
                            placeholder="123456"
                            value={resetForm.code}
                            onChange={(e) => setResetForm({ ...resetForm, code: e.target.value })}
                          />
                        </label>
                        <label>
                          New Password (min 8 characters)
                          <input
                            type="password"
                            required
                            minLength={8}
                            maxLength={72}
                            value={resetForm.newPassword}
                            onChange={(e) => setResetForm({ ...resetForm, newPassword: e.target.value })}
                          />
                        </label>
                        <div className="row" style={{ gap: 8 }}>
                          <button disabled={savingPw}>{savingPw ? 'Resetting...' : 'Reset Password'}</button>
                          <button type="button" className="btn-outline" onClick={() => { setShowForgot(false); setResetStep(1); }}>Cancel</button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: DEACTIVATE / DELETE ACCOUNT */}
          {tab === 'account' && user?.role !== 'admin' && (
            <div className="prof-two-col">
              <div className="panel prof-warn-card">
                <h3>Deactivate Account</h3>
                <p className="muted" style={{ fontSize: '0.88rem' }}>
                  Deactivating disables your login immediately. Your past order history and customer profile will{' '}
                  <strong>remain preserved</strong> in the restaurant's customer records (shown as Deactivated in Admin).
                </p>
                <button type="button" className="prof-btn-warn" disabled={dangerBusy} onClick={deactivateAccount}>
                  {dangerBusy ? 'Deactivating...' : 'Deactivate My Account'}
                </button>
              </div>

              <div className="panel prof-danger-card">
                <h3>Delete Account Permanently</h3>
                <p className="muted" style={{ fontSize: '0.88rem' }}>
                  This permanently deletes your login, saved addresses, and personal details from the system. This action cannot be undone.
                </p>
                <form onSubmit={deleteAccount}>
                  {profile?.hasPassword && (
                    <label>
                      Enter Your Password
                      <input
                        type="password"
                        required
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                      />
                    </label>
                  )}
                  <label>
                    Type <strong>DELETE</strong> to confirm
                    <input
                      required
                      placeholder="DELETE"
                      value={deleteConfirm}
                      onChange={(e) => setDeleteConfirm(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    className="danger"
                    disabled={dangerBusy || deleteConfirm.trim().toUpperCase() !== 'DELETE'}
                  >
                    {dangerBusy ? 'Deleting...' : 'Permanently Delete Account'}
                  </button>
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
