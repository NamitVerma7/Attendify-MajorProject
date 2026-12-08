const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');

const buildPdfReportBuffer = ({ title, subtitle, libraryName, columns, rows }) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', layout: columns.length > 5 ? 'landscape' : 'portrait' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - 80;

    // Header banner
    doc.rect(40, 36, pageWidth, 62).fill('#294B32');
    doc.fillColor('#F7F8F2').fontSize(16).font('Helvetica-Bold').text(title, 54, 48);
    doc
      .fontSize(9.5)
      .font('Helvetica')
      .text(`${libraryName || 'Attendify Library'} · ${subtitle || ''} · Generated ${new Date().toLocaleString()}`, 54, 72);

    let y = 114;
    const colWidth = pageWidth / Math.max(1, columns.length);

    const drawHeaderRow = () => {
      doc.rect(40, y, pageWidth, 22).fill('#E5EBDD');
      doc.fillColor('#294B32').fontSize(8.5).font('Helvetica-Bold');
      columns.forEach((col, idx) => {
        doc.text(col.header, 44 + idx * colWidth, y + 6, {
          width: colWidth - 8,
          ellipsis: true,
        });
      });
      y += 24;
    };

    drawHeaderRow();

    if (rows.length === 0) {
      doc.fillColor('#777D72').fontSize(10).font('Helvetica').text('No records matched the selected criteria.', 44, y + 12);
    } else {
      rows.forEach((row, rIdx) => {
        if (y > doc.page.height - 60) {
          doc.addPage();
          y = 44;
          drawHeaderRow();
        }
        if (rIdx % 2 === 1) {
          doc.rect(40, y - 2, pageWidth, 18).fill('#F7F8F2');
        }
        doc.fillColor('#30352F').fontSize(8.5).font('Helvetica');
        columns.forEach((col, idx) => {
          const val = row[col.key] !== undefined && row[col.key] !== null ? String(row[col.key]) : '—';
          doc.text(val, 44 + idx * colWidth, y + 2, {
            width: colWidth - 8,
            ellipsis: true,
          });
        });
        y += 18;
      });
    }

    doc.end();
  });

const buildExcelReportBuffer = async ({ sheetName, columns, rows, creator }) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = creator || 'Attendify';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName || 'Report');
  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width || 20,
  }));

  sheet.getRow(1).font = { bold: true };
  rows.forEach((row) => sheet.addRow(row));

  return workbook.xlsx.writeBuffer();
};

module.exports = {
  buildPdfReportBuffer,
  buildExcelReportBuffer,
};

