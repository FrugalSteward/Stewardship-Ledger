import PDFDocument from 'pdfkit';
import type { ChurchSettings, YearEndDonorSummary } from '../shared/types.ts';

function formatCurrency(cents: number): string {
  const dollars = cents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}

function formatReadableDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts.map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function generateYearEndPdfBuffer(
  year: number,
  church: ChurchSettings,
  donors: YearEndDonorSummary[],
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margin: 54,
      bufferPages: true,
      info: {
        Title: `${year} Annual Contribution Statement - ${church.church_name}`,
        Author: church.church_name,
        Subject: `IRS Publication 1771 Charitable Contribution Statement (${year})`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const issueDate = new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    if (donors.length === 0) {
      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#0F172A')
        .text(church.church_name, 54, 60);
      doc
        .font('Helvetica')
        .fontSize(11)
        .fillColor('#475569')
        .text(`No contributions were recorded for calendar year ${year}.`, 54, 100);
      doc.end();
      return;
    }

    donors.forEach((donor, donorIndex) => {
      if (donorIndex > 0) {
        doc.addPage();
      }

      const pageLeft = 54;
      const pageRight = 558;
      const contentWidth = pageRight - pageLeft;

      // Helper to render header on initial or overflow page for a donor
      const renderStatementHeader = (isContinuation: boolean) => {
        doc
          .font('Helvetica-Bold')
          .fontSize(16)
          .fillColor('#0F172A')
          .text(church.church_name || 'Church Name Not Configured', pageLeft, 50, {
            width: 310,
          });

        let churchY = doc.y + 2;
        doc.font('Helvetica').fontSize(9.5).fillColor('#475569');
        if (church.address_line1) {
          doc.text(church.address_line1, pageLeft, churchY, { width: 310 });
          churchY = doc.y;
        }
        if (church.address_line2) {
          doc.text(church.address_line2, pageLeft, churchY, { width: 310 });
          churchY = doc.y;
        }
        if (church.ein) {
          doc.text(`Federal EIN / Tax ID: ${church.ein}`, pageLeft, churchY + 2, { width: 310 });
        }

        // Right-aligned Statement Metadata
        doc
          .font('Helvetica-Bold')
          .fontSize(12)
          .fillColor('#0F766E')
          .text(
            isContinuation
              ? `${year} Contribution Statement (Continued)`
              : `${year} Annual Contribution Statement`,
            350,
            50,
            { width: 208, align: 'right' },
          );

        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#475569')
          .text(`Tax Year: Jan 1, ${year} – Dec 31, ${year}`, 350, 70, {
            width: 208,
            align: 'right',
          })
          .text(`Date Issued: ${issueDate}`, 350, 84, { width: 208, align: 'right' });

        if (donor.envelope_number) {
          doc.text(`Donor / Env #: ${donor.envelope_number}`, 350, 98, {
            width: 208,
            align: 'right',
          });
        }

        doc
          .moveTo(pageLeft, 122)
          .lineTo(pageRight, 122)
          .strokeColor('#CBD5E1')
          .lineWidth(1)
          .stroke();
      };

      renderStatementHeader(false);

      // Window-envelope friendly Donor Mailing Block + Summary Box
      const blockTop = 136;

      // Left: Donor Name & Mailing Address
      doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text('DONOR', pageLeft, blockTop);
      doc
        .font('Helvetica-Bold')
        .fontSize(11.5)
        .fillColor('#0F172A')
        .text(donor.full_name, pageLeft, blockTop + 14, { width: 270 });

      let addrY = doc.y + 2;
      doc.font('Helvetica').fontSize(10.5).fillColor('#1E293B');
      if (donor.street) {
        doc.text(donor.street, pageLeft, addrY, { width: 270 });
        addrY = doc.y;
      }
      const cityStateZip = [
        donor.city,
        [donor.state, donor.zip].filter(Boolean).join(' '),
      ]
        .filter(Boolean)
        .join(', ');
      if (cityStateZip) {
        doc.text(cityStateZip, pageLeft, addrY, { width: 270 });
      } else if (!donor.street) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(9.5)
          .fillColor('#94A3B8')
          .text('No mailing address on file', pageLeft, addrY);
      }

      // Right: Total Contribution Box
      doc
        .roundedRect(356, blockTop, 202, 68, 4)
        .fillAndStroke('#F8FAFC', '#CBD5E1');
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#475569')
        .text(`TOTAL ${year} TAX-DEDUCTIBLE GIVING`, 368, blockTop + 12, { width: 178 });
      doc
        .font('Helvetica-Bold')
        .fontSize(20)
        .fillColor('#0F172A')
        .text(formatCurrency(donor.total_cents), 368, blockTop + 28, { width: 178 });
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#64748B')
        .text(
          `${donor.gift_count} recorded ${donor.gift_count === 1 ? 'contribution' : 'contributions'}`,
          368,
          blockTop + 53,
          { width: 178 },
        );

      let cursorY = 224;

      // Fund Summary Section
      if (donor.fund_totals.length > 0) {
        doc
          .font('Helvetica-Bold')
          .fontSize(10)
          .fillColor('#0F172A')
          .text('Summary by Fund Designation', pageLeft, cursorY);
        cursorY += 16;

        doc
          .rect(pageLeft, cursorY, contentWidth, 20)
          .fill('#F1F5F9');
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .fillColor('#334155')
          .text('Fund Designation', pageLeft + 8, cursorY + 6, { width: 320 })
          .text('Total Amount', pageRight - 130, cursorY + 6, { width: 122, align: 'right' });
        cursorY += 20;

        for (const fund of donor.fund_totals) {
          doc
            .font('Helvetica')
            .fontSize(9.5)
            .fillColor('#1E293B')
            .text(fund.fund_name, pageLeft + 8, cursorY + 5, { width: 320 })
            .text(formatCurrency(fund.total_cents), pageRight - 130, cursorY + 5, {
              width: 122,
              align: 'right',
            });
          cursorY += 19;
          doc
            .moveTo(pageLeft, cursorY)
            .lineTo(pageRight, cursorY)
            .strokeColor('#E2E8F0')
            .lineWidth(0.5)
            .stroke();
        }
        cursorY += 18;
      }

      // Itemized Gift Ledger Table
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#0F172A')
        .text('Itemized Contribution Record', pageLeft, cursorY);
      cursorY += 16;

      const drawTableHeader = (y: number) => {
        doc.rect(pageLeft, y, contentWidth, 22).fill('#0F172A');
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor('#FFFFFF')
          .text('Date', pageLeft + 8, y + 7, { width: 78 })
          .text('Fund', pageLeft + 92, y + 7, { width: 145 })
          .text('Method / Check #', pageLeft + 242, y + 7, { width: 115 })
          .text('Memo', pageLeft + 360, y + 7, { width: 75 })
          .text('Amount', pageRight - 100, y + 7, { width: 92, align: 'right' });
        return y + 22;
      };

      cursorY = drawTableHeader(cursorY);

      const bottomReserveForIrsFooter = 620;
      const pageBottomLimit = 730;

      donor.gifts.forEach((gift, idx) => {
        const isLastFew = idx === donor.gifts.length - 1;
        const limit = isLastFew ? bottomReserveForIrsFooter : pageBottomLimit;

        if (cursorY + 20 > limit) {
          doc.addPage();
          renderStatementHeader(true);
          cursorY = 140;
          cursorY = drawTableHeader(cursorY);
        }

        if (idx % 2 === 1) {
          doc.rect(pageLeft, cursorY, contentWidth, 19).fill('#F8FAFC');
        }

        const methodLabel =
          gift.payment_method === 'check'
            ? gift.check_number
              ? `Check #${gift.check_number}`
              : 'Check'
            : gift.payment_method === 'electronic'
              ? gift.check_number
                ? `Online (${gift.check_number})`
                : 'Givelify / Online'
              : 'Cash';

        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#1E293B')
          .text(formatReadableDate(gift.count_date), pageLeft + 8, cursorY + 5, { width: 78 })
          .text(gift.fund_name, pageLeft + 92, cursorY + 5, {
            width: 145,
            ellipsis: true,
            lineBreak: false,
          })
          .text(methodLabel, pageLeft + 242, cursorY + 5, {
            width: 115,
            ellipsis: true,
            lineBreak: false,
          })
          .text(gift.memo || '—', pageLeft + 360, cursorY + 5, {
            width: 75,
            ellipsis: true,
            lineBreak: false,
          })
          .font('Helvetica-Bold')
          .text(formatCurrency(gift.amount_cents), pageRight - 100, cursorY + 5, {
            width: 92,
            align: 'right',
          });

        cursorY += 19;
        doc
          .moveTo(pageLeft, cursorY)
          .lineTo(pageRight, cursorY)
          .strokeColor('#E2E8F0')
          .lineWidth(0.5)
          .stroke();
      });

      // Total Row
      if (cursorY + 28 > bottomReserveForIrsFooter) {
        doc.addPage();
        renderStatementHeader(true);
        cursorY = 140;
      }

      doc.rect(pageLeft, cursorY, contentWidth, 24).fill('#F1F5F9');
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#0F172A')
        .text(`Total Contributions (${year})`, pageLeft + 8, cursorY + 7, { width: 320 })
        .text(formatCurrency(donor.total_cents), pageRight - 110, cursorY + 7, {
          width: 102,
          align: 'right',
        });

      cursorY += 38;

      // Ensure IRS Disclosure + Signature fit cleanly at bottom or current cursor
      const disclosureText =
        church.irs_disclosure_text?.trim() ||
        'No goods or services were provided in exchange for these contributions other than intangible religious benefits.';

      if (cursorY > 635) {
        doc.addPage();
        renderStatementHeader(true);
        cursorY = 148;
      }

      // IRS Publication 1771 Disclosure Box
      doc
        .roundedRect(pageLeft, cursorY, contentWidth, 64, 4)
        .fillAndStroke('#F8FAFC', '#CBD5E1');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text('IRS SUBSTANTIATION & ACKNOWLEDGMENT (IRC § 170(f)(8))', pageLeft + 12, cursorY + 10);
      doc
        .font('Helvetica')
        .fontSize(8.8)
        .fillColor('#334155')
        .text(disclosureText, pageLeft + 12, cursorY + 24, {
          width: contentWidth - 24,
          lineGap: 2,
        });

      const sigY = cursorY + 84;
      doc
        .moveTo(pageLeft, sigY + 18)
        .lineTo(pageLeft + 240, sigY + 18)
        .strokeColor('#94A3B8')
        .lineWidth(0.75)
        .stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0F172A')
        .text(church.treasurer_name || 'Authorized Church Representative', pageLeft, sigY + 23);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#64748B')
        .text(church.treasurer_title || 'Church Treasurer', pageLeft, sigY + 35);

      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#64748B')
        .text(`Statement Generated: ${issueDate}`, pageRight - 220, sigY + 23, {
          width: 220,
          align: 'right',
        });
    });

    doc.end();
  });
}
