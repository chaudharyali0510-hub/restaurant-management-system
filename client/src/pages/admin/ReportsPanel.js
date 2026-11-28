import { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const todayStr = () => new Date().toISOString().slice(0, 10);
const daysAgoStr = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export default function ReportsPanel() {
  const { token } = useAuth();
  const [from, setFrom] = useState(daysAgoStr(29));
  const [to, setTo] = useState(todayStr());
  const [sales, setSales] = useState(null);
  const [orders, setOrders] = useState(null);
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const qs = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const [s, o, i] = await Promise.all([
        api(`/reports/sales${qs}`, { token }),
        api(`/reports/orders${qs}`, { token }),
        api(`/reports/items${qs}`, { token }),
      ]);
      setSales(s);
      setOrders(o);
      setItems(i);
    } catch (e) {
      setError(e.message);
    }
  }, [from, to, token]);

  useEffect(() => { load(); }, [load]);

  const downloadCsv = () => {
    if (!sales || !orders || !items) return;
    const rows = [
      ['Bazm Restaurant Report', `${from} to ${to}`],
      [],
      ['SUMMARY'],
      ['Metric', 'Value'],
      ['Total Orders', sales.orders],
      ['Total Revenue (Rs.)', sales.revenue],
      ['Paid Revenue (Rs.)', sales.paidRevenue],
      ['Average Order (Rs.)', sales.averageOrder],
      [],
      ['ORDERS BY SOURCE'],
      ['Source', 'Orders', 'Revenue (Rs.)'],
      ...Object.entries(orders.bySource).map(([k, v]) => [k, v.count, v.revenue]),
      [],
      ['ORDERS BY TYPE'],
      ['Order Type', 'Orders', 'Revenue (Rs.)'],
      ...Object.entries(orders.byType).map(([k, v]) => [k, v.count, v.revenue]),
      [],
      ['POPULAR ITEMS'],
      ['Item', 'Quantity Sold', 'Revenue (Rs.)'],
      ...items.popular.map((i) => [i.name, i.quantity, i.revenue]),
      [],
      ['WEAKEST ITEMS'],
      ['Item', 'Quantity Sold', 'Revenue (Rs.)'],
      ...items.weak.map((i) => [i.name, i.quantity, i.revenue]),
      [],
      ['DAILY SALES'],
      ['Date', 'Orders', 'Revenue (Rs.)'],
      ...sales.byDay.map((d) => [d.date, d.orders, d.revenue]),
    ];
    const csv = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bazm-report-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printPdf = () => {
    if (!sales || !orders || !items) return;
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const tbl = (headers, bodyRows) =>
      `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
        bodyRows.length
          ? bodyRows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
          : `<tr><td colspan="${headers.length}">No data</td></tr>`
      }</tbody></table>`;

    const html = `<!doctype html><html><head><title>Bazm Report (${esc(from)} to ${esc(to)})</title>
      <style>
        body{font-family:system-ui,sans-serif;color:#123E3A;padding:24px;max-width:900px;margin:0 auto;}
        h1{color:#075B46;margin-bottom:4px;} h2{color:#075B46;border-bottom:2px solid #D99B32;padding-bottom:4px;margin-top:22px;}
        .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:16px 0;}
        .kpi{border:1px solid #ddd;border-radius:8px;padding:12px;background:#FFF8ED;}
        table{width:100%;border-collapse:collapse;margin-top:8px;}
        th,td{border:1px solid #ddd;padding:8px 10px;text-align:left;} th{background:#FFF8ED;}
      </style></head><body>
      <h1>Bazm بزم — Operations Report</h1>
      <p>Period: <strong>${esc(from)}</strong> to <strong>${esc(to)}</strong> · Generated ${esc(new Date().toLocaleString())}</p>
      <div class="kpis">
        <div class="kpi"><div>Orders</div><strong>${sales.orders}</strong></div>
        <div class="kpi"><div>Revenue</div><strong>Rs. ${sales.revenue}</strong></div>
        <div class="kpi"><div>Paid Revenue</div><strong>Rs. ${sales.paidRevenue}</strong></div>
        <div class="kpi"><div>Avg Order</div><strong>Rs. ${sales.averageOrder}</strong></div>
      </div>
      <h2>Orders by Source</h2>
      ${tbl(['Source', 'Orders', 'Revenue (Rs.)'], Object.entries(orders.bySource).map(([k, v]) => [k, v.count, v.revenue]))}
      <h2>Orders by Type</h2>
      ${tbl(['Type', 'Orders', 'Revenue (Rs.)'], Object.entries(orders.byType).map(([k, v]) => [k, v.count, v.revenue]))}
      <h2>Popular Items</h2>
      ${tbl(['Item', 'Sold', 'Revenue (Rs.)'], items.popular.map((i) => [i.name, i.quantity, i.revenue]))}
      <h2>Weakest Items</h2>
      ${tbl(['Item', 'Sold', 'Revenue (Rs.)'], items.weak.map((i) => [i.name, i.quantity, i.revenue]))}
      <h2>Daily Sales</h2>
      ${tbl(['Date', 'Orders', 'Revenue (Rs.)'], sales.byDay.map((d) => [d.date, d.orders, d.revenue]))}
      </body></html>`;
    const w = window.open('', '_blank', 'width=900,height=700');
    w.document.write(html);
    w.document.close();
    w.print();
  };

  return (
    <div>
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <div className="row">
          <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button>Apply</button>
        </div>
        <div className="row">
          <button type="button" className="gold" disabled={!sales} onClick={downloadCsv}>Download CSV</button>
          <button type="button" disabled={!sales} onClick={printPdf}>Print / Save PDF</button>
        </div>
      </form>
      {error && <p className="error">{error}</p>}
      {sales && (
        <div className="grid" style={{ marginBottom: 14 }}>
          <div className="card"><p className="muted">Orders</p><h2>{sales.orders}</h2></div>
          <div className="card"><p className="muted">Revenue</p><h2>Rs. {sales.revenue}</h2></div>
          <div className="card"><p className="muted">Paid revenue</p><h2>Rs. {sales.paidRevenue}</h2></div>
          <div className="card"><p className="muted">Avg order</p><h2>Rs. {sales.averageOrder}</h2></div>
        </div>
      )}
      {orders && (
        <div className="two">
          <div className="panel">
            <h3>By source</h3>
            {Object.entries(orders.bySource).length === 0 && <p className="muted">No orders.</p>}
            {Object.entries(orders.bySource).map(([k, v]) => (
              <div className="row line" key={k}><span><strong>{k}</strong></span><span>{v.count} orders · Rs. {v.revenue}</span></div>
            ))}
          </div>
          <div className="panel">
            <h3>By order type</h3>
            {Object.entries(orders.byType).length === 0 && <p className="muted">No orders.</p>}
            {Object.entries(orders.byType).map(([k, v]) => (
              <div className="row line" key={k}><span><strong>{k}</strong></span><span>{v.count} orders · Rs. {v.revenue}</span></div>
            ))}
          </div>
        </div>
      )}
      {items && (
        <div className="two">
          <div className="panel">
            <h3>Popular items</h3>
            {items.popular.length === 0 && <p className="muted">No sales yet.</p>}
            {items.popular.map((i) => (
              <div className="row line" key={i.name}><span>{i.name}</span><span>{i.quantity} sold · Rs. {i.revenue}</span></div>
            ))}
          </div>
          <div className="panel">
            <h3>Weakest items</h3>
            {items.weak.map((i) => (
              <div className="row line" key={i.name}><span>{i.name}</span><span>{i.quantity} sold · Rs. {i.revenue}</span></div>
            ))}
          </div>
        </div>
      )}
      {sales && sales.byDay.length > 0 && (
        <div className="panel">
          <h3>Daily sales</h3>
          {sales.byDay.map((d) => (
            <div className="row line" key={d.date}><span>{d.date}</span><span>{d.orders} orders · Rs. {d.revenue}</span></div>
          ))}
        </div>
      )}
    </div>
  );
}
