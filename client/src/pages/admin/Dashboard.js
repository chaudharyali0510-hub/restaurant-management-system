import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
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

export default function Dashboard() {
  const { user, logout } = useAuth();
  const role = user.role;
  const tabs = [];
  if (['admin', 'manager', 'cashier', 'waiter'].includes(role)) tabs.push('Orders', 'POS', 'Tables');
  if (['admin', 'manager', 'kitchen'].includes(role)) tabs.push('Kitchen');
  if (['admin', 'manager'].includes(role)) tabs.push('Menu', 'Inventory', 'Reports', 'AI');
  if (['admin', 'manager', 'cashier'].includes(role)) tabs.push('Customers');
  if (['admin', 'manager'].includes(role)) tabs.push('Staff');
  const [tab, setTab] = useState(tabs[0]);

  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>{user.name} <span className="badge">{role}</span></h2>
        <button className="icon-btn dark-icon-btn" onClick={logout} title="Log out" aria-label="Log out">
          <LogoutIcon />
        </button>
      </div>
      <div className="chips">
        {tabs.map((t) => <button key={t} className={t === tab ? 'chip on' : 'chip'} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === 'Orders' && <OrdersPanel />}
      {tab === 'POS' && <PosPanel />}
      {tab === 'Tables' && <TablesPanel />}
      {tab === 'Kitchen' && <KitchenPanel />}
      {tab === 'Menu' && <MenuPanel />}
      {tab === 'Inventory' && <InventoryPanel />}
      {tab === 'Reports' && <ReportsPanel />}
      {tab === 'AI' && <AiPanel />}
      {tab === 'Customers' && <CustomersPanel />}
      {tab === 'Staff' && <StaffPanel />}
    </>
  );
}
