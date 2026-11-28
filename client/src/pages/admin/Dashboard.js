import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { LogoutIcon } from '../../components/Icons';
import OrdersPanel from './OrdersPanel';
import MenuPanel from './MenuPanel';
import PosPanel from './PosPanel';
import TablesPanel from './TablesPanel';
import KitchenPanel from './KitchenPanel';
import InventoryPanel from './InventoryPanel';
import CustomersPanel from './CustomersPanel';
import StaffPanel from './StaffPanel';
import ReportsPanel from './ReportsPanel';
import AiPanel from './AiPanel';
import RidersPanel from './RidersPanel';
import RiderPanel from './RiderPanel';
import SettingsPanel from './SettingsPanel';

export default function Dashboard() {
  const { token, user, logout } = useAuth();
  const role = user.role;
  const tabs = [];
  if (role === 'rider') {
    tabs.push('Deliveries');
  } else {
    if (['admin', 'manager', 'cashier', 'waiter'].includes(role)) tabs.push('Orders', 'POS', 'Tables');
    if (['admin', 'manager', 'kitchen'].includes(role)) tabs.push('Kitchen');
    if (['admin', 'manager'].includes(role)) tabs.push('Riders', 'Menu', 'Inventory', 'Reports', 'AI');
    if (['admin', 'manager', 'cashier'].includes(role)) tabs.push('Customers');
    if (['admin', 'manager'].includes(role)) tabs.push('Staff');
    if (role === 'admin') tabs.push('Settings');
  }

  const [tab, setTab] = useState(tabs[0]);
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
    const t = setInterval(refreshBadges, 10000);
    return () => clearInterval(t);
  }, [refreshBadges, tab]);

  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>{user.name} <span className="badge">{role}</span></h2>
        <button className="icon-btn dark-icon-btn" onClick={logout} title="Log out" aria-label="Log out">
          <LogoutIcon />
        </button>
      </div>
      <div className="chips">
        {tabs.map((t) => (
          <button key={t} className={t === tab ? 'chip on' : 'chip'} onClick={() => setTab(t)}>
            {t}
            {badges[t] > 0 && <span className="chip-badge">{badges[t]}</span>}
          </button>
        ))}
      </div>
      {tab === 'Deliveries' && <RiderPanel />}
      {tab === 'Orders' && <OrdersPanel />}
      {tab === 'POS' && <PosPanel />}
      {tab === 'Tables' && <TablesPanel />}
      {tab === 'Kitchen' && <KitchenPanel />}
      {tab === 'Riders' && <RidersPanel onChange={refreshBadges} />}
      {tab === 'Menu' && <MenuPanel />}
      {tab === 'Inventory' && <InventoryPanel onChange={refreshBadges} />}
      {tab === 'Reports' && <ReportsPanel />}
      {tab === 'AI' && <AiPanel />}
      {tab === 'Customers' && <CustomersPanel />}
      {tab === 'Staff' && <StaffPanel onChange={refreshBadges} />}
      {tab === 'Settings' && <SettingsPanel />}
    </>
  );
}
