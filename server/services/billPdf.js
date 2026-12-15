// Generates a branded Bazm Restaurant Bill PDF as a Buffer (for WhatsApp & receipts).
// Displays both Cash Tax + Total (Cash) and Card Tax + Total (Card) per restaurant policy.
const PDFDocument = require('pdfkit');

const fmtRs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-PK')}`;

// Built-in PDFKit Helvetica only supports Latin/WinAnsi glyphs; avoid garbled boxes for non-Latin names.
function safeLatin(str, fallback = '') {
  const cleaned = String(str || '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

function generateOrderBillPdf(order, settings = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 28 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const left = 28;
    const right = pageW - 28;
    const contentW = right - left;

    const restaurantName = safeLatin(settings?.restaurantName, 'Bazm Restaurant');
    const restaurantAddr = safeLatin(settings?.address, '');
    const restaurantPhone = safeLatin(settings?.phone, '');

    // Brand Header Banner
    doc.rect(0, 0, pageW, 74).fill('#143d2d');
    doc.fillColor('#f4e2b8').font('Helvetica-Bold').fontSize(18).text(restaurantName.toUpperCase(), left, 18, {
      width: contentW,
      align: 'center',
    });
    const subLine = [restaurantAddr, restaurantPhone].filter(Boolean).join('  |  ') || 'Official Order Bill';
    doc.fillColor('#d8e6df').font('Helvetica').fontSize(8.5).text(subLine, left, 42, {
      width: contentW,
      align: 'center',
    });
    doc.rect(0, 74, pageW, 3).fill('#d4a359');

    // Title & Order Metadata
    let y = 90;
    doc.fillColor('#143d2d').font('Helvetica-Bold').fontSize(12).text('ORDER BILL', left, y);
    doc
      .fillColor('#555555')
      .font('Helvetica')
      .fontSize(8.5)
      .text(new Date(order.createdAt || Date.now()).toLocaleString('en-PK'), left, y + 2, {
        width: contentW,
        align: 'right',
      });

    y += 20;
    doc.roundedRect(left, y, contentW, 66, 6).fill('#f7f5ef');
    doc.fillColor('#222222').font('Helvetica-Bold').fontSize(9).text(`Ref: ${order.reference}`, left + 10, y + 9);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .text(
        `Source: ${String(order.source || 'whatsapp').toUpperCase()}   |   Type: ${
          order.orderType === 'delivery' ? 'Delivery' : order.orderType === 'dine_in' ? 'Dine-In' : 'Pickup'
        }`,
        left + 10,
        y + 23
      );

    const custName = safeLatin(order.customer?.name, 'WhatsApp Customer');
    const custPhone = safeLatin(order.customer?.phone, '—');
    doc.text(`Customer: ${custName}   |   Phone: ${custPhone}`, left + 10, y + 36, { width: contentW - 20 });
    if (order.customer?.address) {
      doc.text(`Address: ${safeLatin(order.customer.address, order.customer.address)}`, left + 10, y + 49, {
        width: contentW - 20,
        ellipsis: true,
      });
    }

    // Items Table Header
    y += 80;
    doc.rect(left, y, contentW, 18).fill('#143d2d');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
    doc.text('ITEM', left + 8, y + 5, { width: contentW - 125 });
    doc.text('QTY', right - 115, y + 5, { width: 28, align: 'center' });
    doc.text('RATE', right - 85, y + 5, { width: 40, align: 'right' });
    doc.text('AMOUNT', right - 44, y + 5, { width: 38, align: 'right' });

    y += 22;
    const items = Array.isArray(order.items) ? order.items : [];
    items.forEach((item, idx) => {
      if (y > doc.page.height - 150) {
        doc.addPage();
        y = 32;
      }
      const lineTotal = (Number(item.price) || 0) * (Number(item.quantity) || 1);
      const label = safeLatin(`${item.name}${item.portion ? ` (${item.portion})` : ''}`, 'Menu Item');
      if (idx % 2 === 1) {
        doc.rect(left, y - 3, contentW, 17).fill('#faf9f5');
      }
      doc.fillColor('#222222').font('Helvetica').fontSize(8.5);
      doc.text(label, left + 8, y, { width: contentW - 125, ellipsis: true });
      doc.text(String(item.quantity || 1), right - 115, y, { width: 28, align: 'center' });
      doc.text(Math.round(Number(item.price) || 0).toLocaleString('en-PK'), right - 85, y, { width: 40, align: 'right' });
      doc.font('Helvetica-Bold').text(Math.round(lineTotal).toLocaleString('en-PK'), right - 44, y, {
        width: 38,
        align: 'right',
      });
      y += 18;
    });

    // Divider
    y += 4;
    doc.moveTo(left, y).lineTo(right, y).strokeColor('#d6d1c4').lineWidth(1).stroke();
    y += 10;

    // Totals (always showing both Cash and Card tax options per business rule)
    const subtotal = Number(order.subtotal) || 0;
    const discountAmount = Number(order.discountAmount) || 0;
    const deliveryFee = Number(order.deliveryFee) || 0;
    const cashRate = Number(settings?.tax?.cash ?? order.taxRate ?? 0);
    const cardRate = Number(settings?.tax?.card ?? 0);
    const cashTax = Math.round((subtotal * cashRate) / 100);
    const cardTax = Math.round((subtotal * cardRate) / 100);
    const netBase = Math.max(0, subtotal - discountAmount) + deliveryFee;
    const cashTotal = netBase + cashTax;
    const cardTotal = netBase + cardTax;

    const addRow = (label, value, bold = false, color = '#222222') => {
      doc.fillColor(color).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 9.5 : 8.5);
      doc.text(label, left + 8, y, { width: contentW - 100 });
      doc.text(value, right - 95, y, { width: 89, align: 'right' });
      y += bold ? 15 : 13;
    };

    addRow('Items Subtotal', fmtRs(subtotal));
    if (discountAmount > 0) addRow('Discount', `- ${fmtRs(discountAmount)}`, false, '#b45309');
    if (deliveryFee > 0) addRow('Delivery Fee', fmtRs(deliveryFee));

    y += 4;
    doc.roundedRect(left, y, contentW, 60, 6).fill('#f2f7f4');
    y += 7;
    addRow(`Cash Tax (${cashRate}%)`, fmtRs(cashTax), false, '#334155');
    addRow('Grand Total (Cash)', fmtRs(cashTotal), true, '#143d2d');
    addRow(`Card Tax (${cardRate}%)`, fmtRs(cardTax), false, '#334155');
    addRow('Grand Total (Card)', fmtRs(cardTotal), true, '#143d2d');

    y += 10;
    const payStatus = String(order.payment?.status || 'unpaid').toUpperCase();
    doc
      .fillColor('#666666')
      .font('Helvetica')
      .fontSize(8)
      .text(`Payment Status: ${payStatus}   |   Thank you for ordering from ${restaurantName}!`, left, y, {
        width: contentW,
        align: 'center',
      });

    doc.end();
  });
}

module.exports = { generateOrderBillPdf };
