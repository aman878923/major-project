const PDFDocument = require("pdfkit");

const BRAND = "#215746";
const BRAND_LIGHT = "#edf4f1";
const TEXT_MAIN = "#1b2621";
const TEXT_MUTED = "#56635c";
const BORDER = "#dcdbd0";

// Built-in PDFKit Helvetica uses WinAnsiEncoding and lacks the U+20B9 Rupee glyph,
// so PDF currency amounts are formatted with "INR " to prevent garbled characters.
function formatInr(amount) {
  const num = Number(amount || 0);
  return `INR ${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function drawKeyValueRow(doc, label, value, y, opts = {}) {
  const { left = 50, right = 545, bold = false, color = TEXT_MAIN, size = 10 } = opts;
  doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color);
  doc.text(label, left, y, { width: 290 });
  doc.text(value, left + 290, y, { width: right - (left + 290), align: "right" });
}

function streamReceiptPdf(res, receipt) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 50,
    info: {
      Title: `Wanderlust Booking Receipt ${receipt.reference}`,
      Author: "Wanderlust",
      Subject: `Booking confirmation for ${receipt.listingTitle}`,
    },
  });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="wanderlust-receipt-${receipt.reference}.pdf"`);
  res.setHeader("Cache-Control", "private, no-store");

  doc.on("error", (err) => {
    console.error("PDF generation error:", err.message);
    if (!res.headersSent) {
      res.status(500).end("Could not generate PDF receipt.");
    } else {
      res.destroy(err);
    }
  });

  doc.pipe(res);

  const pageLeft = 50;
  const pageRight = 545;
  const contentWidth = pageRight - pageLeft;

  // Header brand band
  doc.roundedRect(pageLeft, 45, contentWidth, 74, 8).fill(BRAND);
  doc.font("Helvetica-Bold").fontSize(22).fillColor("#ffffff").text("Wanderlust", pageLeft + 24, 62);
  doc.font("Helvetica").fontSize(10).fillColor("#d9ebe4").text("Booking Confirmation / Receipt", pageLeft + 24, 88);

  doc.font("Helvetica-Bold").fontSize(11).fillColor("#ffffff").text(receipt.reference, pageLeft + 260, 65, {
    width: contentWidth - 284,
    align: "right",
  });
  doc.font("Helvetica").fontSize(9).fillColor("#d9ebe4").text(`Status: ${receipt.statusLabel}`, pageLeft + 260, 84, {
    width: contentWidth - 284,
    align: "right",
  });
  doc.text(`Issued: ${receipt.issuedAtLabel}`, pageLeft + 260, 98, {
    width: contentWidth - 284,
    align: "right",
  });

  let y = 142;

  // Property summary box
  doc.font("Helvetica-Bold").fontSize(14).fillColor(TEXT_MAIN).text(receipt.listingTitle, pageLeft, y, {
    width: contentWidth,
  });
  y = doc.y + 4;
  if (receipt.locationLabel) {
    doc.font("Helvetica").fontSize(10).fillColor(TEXT_MUTED).text(receipt.locationLabel, pageLeft, y, {
      width: contentWidth,
    });
    y = doc.y + 4;
  }
  if (receipt.propertyAddress) {
    doc.font("Helvetica").fontSize(9.5).fillColor(TEXT_MAIN).text(`Address: ${receipt.propertyAddress}`, pageLeft, y, {
      width: contentWidth,
    });
    y = doc.y + 4;
  }

  y += 12;
  doc.moveTo(pageLeft, y).lineTo(pageRight, y).strokeColor(BORDER).lineWidth(1).stroke();
  y += 16;

  // Stay details grid (2 columns)
  const colMid = pageLeft + contentWidth / 2 + 10;
  const colWidth = contentWidth / 2 - 14;

  doc.roundedRect(pageLeft, y, contentWidth, 92, 6).fillAndStroke(BRAND_LIGHT, BORDER);
  const boxTop = y + 14;

  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(TEXT_MUTED).text("CHECK-IN", pageLeft + 16, boxTop);
  doc.font("Helvetica-Bold").fontSize(11).fillColor(TEXT_MAIN).text(receipt.checkInLabel, pageLeft + 16, boxTop + 13);
  doc.font("Helvetica").fontSize(9).fillColor(TEXT_MUTED).text(`After ${receipt.checkInTime}`, pageLeft + 16, boxTop + 28);

  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(TEXT_MUTED).text("CHECK-OUT", colMid, boxTop);
  doc.font("Helvetica-Bold").fontSize(11).fillColor(TEXT_MAIN).text(receipt.checkOutLabel, colMid, boxTop + 13);
  doc.font("Helvetica").fontSize(9).fillColor(TEXT_MUTED).text(`Before ${receipt.checkOutTime}`, colMid, boxTop + 28);

  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(TEXT_MUTED).text("GUESTS", pageLeft + 16, boxTop + 50);
  doc.font("Helvetica").fontSize(10).fillColor(TEXT_MAIN).text(
    `${receipt.guests} ${receipt.guests === 1 ? "guest" : "guests"} · ${receipt.nights} ${receipt.nights === 1 ? "night" : "nights"}`,
    pageLeft + 16,
    boxTop + 62,
    { width: colWidth }
  );

  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(TEXT_MUTED).text("CANCELLATION POLICY", colMid, boxTop + 50);
  doc.font("Helvetica").fontSize(10).fillColor(TEXT_MAIN).text(
    receipt.cancellationPolicyLabel,
    colMid,
    boxTop + 62,
    { width: colWidth }
  );

  y += 116;

  // Parties section
  doc.font("Helvetica-Bold").fontSize(9).fillColor(TEXT_MUTED).text("GUEST", pageLeft, y);
  doc.font("Helvetica-Bold").fontSize(9).fillColor(TEXT_MUTED).text("HOST", colMid, y);
  y += 14;
  doc.font("Helvetica-Bold").fontSize(11).fillColor(TEXT_MAIN).text(receipt.guestName, pageLeft, y, { width: colWidth });
  doc.font("Helvetica-Bold").fontSize(11).fillColor(TEXT_MAIN).text(receipt.hostName, colMid, y, { width: colWidth });
  y += 15;
  doc.font("Helvetica").fontSize(9).fillColor(TEXT_MUTED).text(`@${receipt.guestUsername}`, pageLeft, y, { width: colWidth });
  doc.font("Helvetica").fontSize(9).fillColor(TEXT_MUTED).text(`@${receipt.hostUsername}`, colMid, y, { width: colWidth });

  y += 30;
  doc.moveTo(pageLeft, y).lineTo(pageRight, y).strokeColor(BORDER).lineWidth(1).stroke();
  y += 18;

  // Price breakdown
  doc.font("Helvetica-Bold").fontSize(12).fillColor(TEXT_MAIN).text("Price Breakdown", pageLeft, y);
  y += 22;

  const nightlyLabel = `${formatInr(receipt.nightlyRate)} x ${receipt.nights} ${receipt.nights === 1 ? "night" : "nights"}`;
  drawKeyValueRow(doc, nightlyLabel, formatInr(receipt.subtotal), y, { color: TEXT_MUTED });
  y += 20;

  drawKeyValueRow(doc, "Cleaning & housekeeping fee", formatInr(receipt.cleaningFee), y, { color: TEXT_MUTED });
  y += 20;

  if (receipt.estimatedTax != null) {
    drawKeyValueRow(doc, "Estimated tax", formatInr(receipt.estimatedTax), y, { color: TEXT_MUTED });
    y += 20;
  }

  y += 4;
  doc.moveTo(pageLeft, y).lineTo(pageRight, y).strokeColor(BORDER).lineWidth(1).stroke();
  y += 14;

  drawKeyValueRow(doc, "Total (INR)", formatInr(receipt.total), y, {
    bold: true,
    size: 13,
    color: BRAND,
  });
  y += 26;

  if (receipt.status === "cancelled" && receipt.refundAmount != null) {
    doc.roundedRect(pageLeft, y, contentWidth, 38, 6).fillAndStroke("#fdf2f2", "#f1c8c8");
    drawKeyValueRow(
      doc,
      `Cancellation refund (${receipt.refundPercentage ?? 0}%)`,
      formatInr(receipt.refundAmount),
      y + 12,
      { left: pageLeft + 14, right: pageRight - 14, bold: true, color: "#8a2323", size: 10.5 }
    );
    y += 56;
  }

  // Disclaimer & footer
  y = Math.max(y + 24, 650);
  doc.moveTo(pageLeft, y).lineTo(pageRight, y).strokeColor(BORDER).lineWidth(1).stroke();
  y += 14;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(TEXT_MAIN).text("Important note", pageLeft, y);
  y += 13;
  doc.font("Helvetica").fontSize(8.5).fillColor(TEXT_MUTED).text(
    "This document is a Wanderlust booking confirmation and price receipt based on the quoted terms saved at the time of booking. It is not a GST tax invoice or proof of online payment settlement.",
    pageLeft,
    y,
    { width: contentWidth, lineGap: 2 }
  );
  y = doc.y + 12;
  doc.fontSize(8).fillColor(TEXT_MUTED).text(
    `Booking ID: ${receipt.bookingId}  ·  Generated by Wanderlust`,
    pageLeft,
    y,
    { width: contentWidth, align: "center" }
  );

  doc.end();
}

module.exports = { streamReceiptPdf, formatInr };
