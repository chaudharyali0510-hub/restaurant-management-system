import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import {
  CartIcon, PosIcon, TablesIcon, KitchenIcon, RidersIcon,
  MenuDishIcon, InventoryIcon, UsersIcon, ReportsIcon, AiIcon,
  SettingsIcon, BellIcon, LogoutIcon, HamburgerIcon, StarIcon,
} from '../../components/Icons';
import OrdersPanel from './OrdersPanel';
import MenuPanel from './MenuPanel';
import PosPanel from './PosPanel';
import TablesPanel from './TablesPanel';
import KitchenPanel from './KitchenPanel';
import InventoryPanel from './InventoryPanel';
import CustomersPanel from './CustomersPanel';
import StaffPanel from './StaffPanel';
import ReportsPanel from './ReportsPanel';
import FeedbackPanel from './FeedbackPanel';
import AiPanel from './AiPanel';
import RidersPanel from './RidersPanel';
import RiderPanel from './RiderPanel';
import SettingsPanel from './SettingsPanel';

const NAV_META = {
  Orders: { icon: <CartIcon />, group: 1, title: 'Orders', subtitle: 'Manage and track all your restaurant orders' },
  POS: { icon: <PosIcon />, group: 1, title: 'Point of Sale', subtitle: 'Create dine-in and takeaway orders quickly' },
  Tables: { icon: <TablesIcon />, group: 1, title: 'Tables', subtitle: 'Monitor floor seating, occupancy, and reservations' },
  Kitchen: { icon: <KitchenIcon />, group: 1, title: 'Kitchen Queue', subtitle: 'Live preparation tickets from received to ready' },
  Riders: { icon: <RidersIcon />, group: 1, title: 'Delivery Riders', subtitle: 'Assign deliveries and monitor rider availability' },
  Deliveries: { icon: <RidersIcon />, group: 1, title: 'My Deliveries', subtitle: 'Track assigned deliveries and update your availability' },
  Menu: { icon: <MenuDishIcon />, group: 2, title: 'Menu Management', subtitle: 'Manage categories, dishes, portions, add-ons & ingredients' },
  Inventory: { icon: <InventoryIcon />, group: 2, title: 'Inventory', subtitle: 'Track ingredient stock levels and low-stock thresholds' },
  Customers: { icon: <UsersIcon />, group: 2, title: 'Customers', subtitle: 'Customer directory, order counts, and purchase history' },
  Staff: { icon: <UsersIcon />, group: 2, title: 'Staff & Approvals', subtitle: 'Manage team roles and manager approval requests' },
  Reports: { icon: <ReportsIcon />, group: 3, title: 'Reports & Analytics', subtitle: 'Sales summaries, item performance, and CSV/PDF exports' },
  Feedback: { icon: <StarIcon />, group: 3, title: 'Dine-in Feedback', subtitle: 'Customer QR reviews, dish sentiment, and service insights' },
  AI: { icon: <AiIcon />, group: 3, title: 'Business Advisor', subtitle: 'Admin-only Gemini insights, dish margins, and reversible actions' },
  Settings: { icon: <SettingsIcon />, group: 3, title: 'Restaurant Settings', subtitle: 'Configure Cash/Card tax rates, hours, and restaurant profile' },
};

const initialsOf = (name) =>
  String(name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

export default function Dashboard() {
  const { token, user, logout } = useAuth();
  const role = user.role;

  const tabs = [];
  if (role === 'rider') {
    tabs.push('Deliveries');
  } else {
    if (['admin', 'manager', 'cashier', 'waiter'].includes(role)) tabs.push('Orders', 'POS', 'Tables');
    if (['admin', 'manager', 'kitchen'].includes(role)) tabs.push('Kitchen');
    if (['admin', 'manager'].includes(role)) tabs.push('Riders', 'Menu', 'Inventory');
    if (['admin', 'manager', 'cashier'].includes(role)) tabs.push('Customers');
    if (['admin', 'manager'].includes(role)) tabs.push('Staff', 'Reports', 'Feedback');
    if (role === 'admin') tabs.push('AI', 'Settings');
  }

  const [tab, setTab] = useState(tabs[0]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const [badges, setBadges] = useState({ Inventory: 0, Staff: 0, Riders: 0 });

  const refreshBadges = useCallback(async () => {
    const next = { Inventory: 0, Staff: 0, Riders: 0 };
    const tasks = [];
    if (['admin', 'manager'].includes(role)) {
      tasks.push(
        api('/inventory', { token })
          .then((d) => { next.Inventory = d?.summary?.lowStock || 0; })
          .catch(() => {})
      );
      tasks.push(
        api('/riders', { token })
          .then((d) => { next.Riders = (d?.unassignedOrders || []).length; })
          .catch(() => {})
      );
    }
    if (role === 'admin') {
      tasks.push(
        api('/employees/requests', { token })
          .then((list) => { next.Staff = (list || []).filter((r) => r.status === 'pending').length; })
          .catch(() => {})
      );
    }
    await Promise.all(tasks);
    setBadges(next);
  }, [role, token]);

  useEffect(() => {
    refreshBadges();
    const socket = getSocket();
    socket.on('orders:changed', refreshBadges);
    socket.on('inventory:changed', refreshBadges);
    const t = setInterval(refreshBadges, 30000);
    return () => {
      socket.off('orders:changed', refreshBadges);
      socket.off('inventory:changed', refreshBadges);
      clearInterval(t);
    };
  }, [refreshBadges, tab]);

  const totalAlerts = (badges.Inventory || 0) + (badges.Staff || 0) + (badges.Riders || 0);
  const meta = NAV_META[tab] || { title: tab, subtitle: '' };

  const selectTab = (t) => {
    setTab(t);
    setSidebarOpen(false);
  };

  return (
    <div className={sidebarPinned ? 'staff-shell sidebar-pinned' : 'staff-shell'}>
      {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}

      <aside className={`staff-sidebar${sidebarOpen ? ' open' : ''}${sidebarPinned ? ' pinned' : ''}`}>
        <button
          type="button"
          className="sidebar-pin-btn"
          onClick={() => setSidebarPinned((p) => !p)}
          title={sidebarPinned ? 'Collapse sidebar' : 'Pin sidebar open'}
          aria-label={sidebarPinned ? 'Collapse sidebar' : 'Pin sidebar open'}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>

        <Link to="/" className="sidebar-brand" title="Back to storefront">
          <span className="sidebar-brand-badge">بزم</span>
          <div className="sidebar-brand-text">
            <span>Bazm</span>
            <span className="urdu">بزم</span>
          </div>
        </Link>

        <nav className="sidebar-nav">
          {[1, 2, 3].map((grp) => {
            const grpTabs = tabs.filter((t) => NAV_META[t]?.group === grp);
            if (grpTabs.length === 0) return null;
            return (
              <div className="sidebar-group" key={grp}>
                {grpTabs.map((t) => (
                  <button
                    key={t}
                    type="button"
                    title={t}
                    className={t === tab ? 'sidebar-item active' : 'sidebar-item'}
                    onClick={() => selectTab(t)}
                  >
                    <span className="sidebar-icon">{NAV_META[t]?.icon}</span>
                    <span className="sidebar-label">{t}</span>
                    {badges[t] > 0 && <span className="sidebar-badge">{badges[t]}</span>}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <Link to="/profile" className="sidebar-user-chip" title={`My Profile & Password (${user.name})`}>
            <span className="sidebar-user-avatar">{initialsOf(user.name)}</span>
            <div className="sidebar-user-meta">
              <span className="sidebar-user-name">{user.name}</span>
              <span className="sidebar-user-role">{role}</span>
            </div>
          </Link>
          <button
            type="button"
            className="sidebar-item sidebar-logout-btn"
            onClick={logout}
            title="Log out"
            aria-label="Log out"
          >
            <span className="sidebar-icon"><LogoutIcon /></span>
            <span className="sidebar-label">Log out</span>
          </button>
        </div>
      </aside>

      <div className="staff-main">
        <header className="staff-topbar">
          <div className="row" style={{ gap: 10 }}>
            <button
              type="button"
              className="topbar-icon-btn mobile-menu-btn"
              aria-label="Open menu"
              onClick={() => setSidebarOpen((o) => !o)}
            >
              <HamburgerIcon />
            </button>
            <Link to="/" className="topbar-store-link">View Storefront &rarr;</Link>
          </div>

          <div className="row" style={{ gap: 12 }}>
            <button
              type="button"
              className="topbar-icon-btn"
              title={totalAlerts > 0 ? `${totalAlerts} alerts (Inventory / Staff / Riders)` : 'No alerts'}
              onClick={() => {
                if (badges.Staff > 0 && tabs.includes('Staff')) selectTab('Staff');
                else if (badges.Inventory > 0 && tabs.includes('Inventory')) selectTab('Inventory');
                else if (badges.Riders > 0 && tabs.includes('Riders')) selectTab('Riders');
              }}
            >
              <BellIcon />
              {totalAlerts > 0 && <span className="topbar-dot" />}
            </button>

            <Link to="/profile" className="topbar-user" title="My Profile & Password" style={{ textDecoration: 'none' }}>
              <span className="topbar-avatar">{initialsOf(user.name)}</span>
              <span className="topbar-name">{user.name}</span>
              <span className="topbar-role">{role}</span>
            </Link>

            <button
              type="button"
              className="topbar-icon-btn topbar-logout"
              onClick={logout}
              title="Log out"
              aria-label="Log out"
            >
              <LogoutIcon />
            </button>
          </div>
        </header>

        <div className="staff-content">
          {tab !== 'Orders' && tab !== 'Menu' && (
            <div className="page-head">
              <div>
                <h1 className="page-title">{meta.title}</h1>
                <p className="page-sub">{meta.subtitle}</p>
              </div>
            </div>
          )}

          {tab === 'Deliveries' && <RiderPanel />}
          {tab === 'Orders' && (
            <OrdersPanel
              onNewOrder={tabs.includes('POS') ? () => selectTab('POS') : null}
              onAssignRider={tabs.includes('Riders') ? () => selectTab('Riders') : null}
            />
          )}
          {tab === 'POS' && <PosPanel />}
          {tab === 'Tables' && <TablesPanel />}
          {tab === 'Kitchen' && <KitchenPanel />}
          {tab === 'Riders' && <RidersPanel onChange={refreshBadges} />}
          {tab === 'Menu' && <MenuPanel />}
          {tab === 'Inventory' && <InventoryPanel onChange={refreshBadges} />}
          {tab === 'Reports' && <ReportsPanel />}
          {tab === 'Feedback' && <FeedbackPanel />}
          {tab === 'AI' && <AiPanel onNavigateTab={setTab} onDataChanged={refreshBadges} />}
          {tab === 'Customers' && <CustomersPanel />}
          {tab === 'Staff' && <StaffPanel onChange={refreshBadges} />}
          {tab === 'Settings' && <SettingsPanel />}
        </div>
      </div>
    </div>
  );
}
